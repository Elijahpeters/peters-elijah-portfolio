// Isolated descriptive measurement pilot; not a production measurement registry.
// Measurements refer to observed points and the piecewise-linear interpolant only.
// No inference of physical uncertainty, hidden peaks or future periodic stability.
const LIMIT = 120000;
const insist = (x, m) => { if (!x) throw Error(m); };
const finite = Number.isFinite;
const keys = (x, k) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === k.length && k.every(y => Object.hasOwn(x,y));
const stable = x => x === null || typeof x !== 'object' ? JSON.stringify(x) : Array.isArray(x) ? '['+x.map(stable).join(',')+']' : '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
export async function hash(x) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(typeof x==='string'?x:stable(x)))),b=>b.toString(16).padStart(2,'0')).join('');
}
const sha = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
function validateProvenance(p) {
  insist(keys(p,['revision','runId','deckHash','engineHash','vector','path','version']) &&
    sha(p.revision)&&sha(p.deckHash)&&sha(p.engineHash)&&Number.isSafeInteger(p.runId)&&p.runId>0&&
    typeof p.vector==='string'&&p.vector.length>0&&p.vector.length<=128&&['main','probe'].includes(p.path)&&p.version==='ngspice-47','Invalid observation identity');
}
function rawPoints(p) {
  insist(Array.isArray(p)&&p.length>=2&&p.length<=LIMIT,'Invalid raw sample count');
  let prev=-Infinity;
  for (const a of p) {
    insist(Array.isArray(a)&&a.length===2&&a.every(finite)&&a[0]>=0&&a[0]>prev&&Math.abs(a[1])<=1e100,'Malformed or unordered sample');
    prev=a[0];
  }
}
const validUnit=u=>['V','A','W'].includes(u);
export async function trace(points,unit,provenance) {
  points=structuredClone(points); provenance=structuredClone(provenance);
  rawPoints(points); validateProvenance(provenance); insist(validUnit(unit),'Invalid observed unit');
  const data={format:'ohmspire-observed-raw-v1',points,unit,provenance};
  return {...data,hash:await hash(data)};
}
async function verifiedTrace(t,expected) {
  t=structuredClone(t);
  insist(keys(t,['format','points','unit','provenance','hash'])&&t.format==='ohmspire-observed-raw-v1','Only raw trace envelopes may be measured');
  insist(expected&&stable(t.provenance)===stable(expected),'Stale or substituted observation');
  const r=await trace(t.points,t.unit,t.provenance);
  insist(t.hash===r.hash,'Observation digest mismatch');
  return r;
}
function windowPoints(points,w) {
  insist(keys(w,['start','end','maxGap'])&&finite(w.start)&&finite(w.end)&&finite(w.maxGap)&&w.start<w.end&&w.maxGap>0,'Invalid measurement window');
  insist(w.start>=points[0][0]&&w.end<=points.at(-1)[0],'Incomplete requested observation window');
  const out=[];
  // Check all overlapping raw intervals before clipping; hiding a gap at a
  // window boundary by clipping it shorter must not allow acceptance.
  for(let i=1;i<points.length;i++){
    const [a,y]=points[i-1],[b,z]=points[i];
    const l=Math.max(a,w.start),r=Math.min(b,w.end);
    if(!(r>l))continue;
    insist(b-a<=w.maxGap*(1+1e-12),'Observation contains an acquisition gap');
    const at=t=>t===a?y:t===b?z:y*(1-(t-a)/(b-a))+z*((t-a)/(b-a));
    if(!out.length)out.push([l,at(l)]);
    out.push([r,at(r)]);
  }
  insist(out.length>=2&&out[0][0]===w.start&&out.at(-1)[0]===w.end,'Incomplete clipped window');
  return out;
}
const descriptor='DESCRIPTIVE_ONLY';
const base=(t,kind,unit,value,w)=>({kind,unit,value,window:w,traceHash:t.hash,provenance:t.provenance,status:descriptor,
  method:'piecewise-linear observed samples; sample gap check is not uncertainty qualification',performanceVerdict:'NOT_TESTED'});
const sum=(numbers)=>{
  let s=0,c=0;
  for(const x of numbers){const y=x-c,t=s+y;c=(t-s)-y;s=t;}
  insist(finite(s),'Numerical accumulation overflow');return s;
};
function integrate(points,f){
  return sum(points.slice(1).map(([t,y],i)=>{const [s,x]=points[i];return (t-s)*f(x,y);}));
}
function cross(points,level,dir) {
  const times=[];
  for(let i=1;i<points.length;i++){
    const [t,x]=points[i-1],[s,y]=points[i];
    if(dir==='rise'?(x<level&&y>=level):(x>level&&y<=level))
      times.push(t+(s-t)*(level-x)/(y-x));
  }
  return times;
}
export async function measure(t,expected,spec) {
  t=await verifiedTrace(t,expected);spec=structuredClone(spec);
  const basic=['min','max','peakAbs','peakToPeak','average','rms'];
  const type=spec?.kind;
  const fields=basic.includes(type)?['kind','window']:
    type==='riseTime'||type==='fallTime'?['kind','window','low','high']:
    type==='frequency'||type==='ripplePeriodic'?['kind','window','threshold']:
    type==='overshoot'||type==='settlingObserved'?['kind','window','initial','target','band']:null;
  insist(fields&&keys(spec,fields),'Unsupported measurement or invalid typed fields');
  const p=windowPoints(t.points,spec.window),n=p.length,duration=spec.window.end-spec.window.start;
  let lo=Infinity,hi=-Infinity;
  for(const [,v] of p){lo=Math.min(lo,v);hi=Math.max(hi,v);}
  let val,unit=t.unit;
  switch(type){
    case'min':val=lo;break;case'max':val=hi;break;
    case'peakAbs':val=Math.max(Math.abs(lo),Math.abs(hi));break;
    case'peakToPeak':val=hi-lo;break;
    case'average':val=integrate(p,(a,b)=>(a+b)/2)/duration;break;
    case'rms':val=Math.sqrt(integrate(p,(a,b)=>(a*a+a*b+b*b)/3)/duration);break;
    case'riseTime': case'fallTime':{
      insist(finite(spec.low)&&finite(spec.high)&&spec.low<spec.high,'Invalid transition thresholds');
      const dir=type==='riseTime'?'rise':'fall';
      const first=dir==='rise'?spec.low:spec.high,second=dir==='rise'?spec.high:spec.low;
      const a=cross(p,first,dir),b=cross(p,second,dir);
      insist(a.length===1&&b.length===1&&b[0]>a[0]&&cross(p,first,dir==='rise'?'fall':'rise').length===0&&cross(p,second,dir==='rise'?'fall':'rise').length===0,'Not one complete unambiguous transition');
      unit='s';val=b[0]-a[0];break;
    }
    case'frequency':case'ripplePeriodic':{
      insist(finite(spec.threshold)&&spec.threshold>lo&&spec.threshold<hi,'Invalid cycle threshold');
      const a=cross(p,spec.threshold,'rise'),b=cross(p,spec.threshold,'fall');
      insist(a.length>=4&&a.length<=512&&b.length<=513,'Between three and 511 complete observed cycles required');
      const peaks=[];const troughs=[];let sampleIndex=0,fallIndex=0;
      for(let i=1;i<a.length;i++){
        const left=a[i-1],right=a[i];
        while(fallIndex<b.length&&b[fallIndex]<=left)fallIndex++;
        insist(b[fallIndex]<right&&!(b[fallIndex+1]<right),'Multiple/incomplete observed cycle crossings');
        while(sampleIndex<p.length&&p[sampleIndex][0]<=left)sampleIndex++;
        let max=spec.threshold,min=spec.threshold;
        while(sampleIndex<p.length&&p[sampleIndex][0]<right){max=Math.max(max,p[sampleIndex][1]);min=Math.min(min,p[sampleIndex++][1]);}
        peaks.push(max);troughs.push(min);
      }
      const periods=a.slice(1).map((x,i)=>x-a[i]), period=sum(periods)/periods.length;
      // Conservative descriptive startup/drift/beat screen; neither proof
      // of periodic waveform nor guarantee against hidden sampled excursions.
      const stableRange=(a,den)=>Math.max(...a)-Math.min(...a)<=0.02*den;
      insist(stableRange(periods,period)&&stableRange(peaks,hi-lo)&&stableRange(troughs,hi-lo),'Observed cycles not similar in period and extrema');
      if(type==='frequency'){unit='Hz';val=1/period;}else val=sum(peaks.map((x,i)=>x-troughs[i]))/peaks.length;
      break;
    }
    case'overshoot':case'settlingObserved':{
      insist(finite(spec.initial)&&finite(spec.target)&&spec.initial!==spec.target&&finite(spec.band)&&spec.band>0&&spec.band<Math.abs(spec.target-spec.initial),'Invalid target/band');
      const span=Math.abs(spec.target-spec.initial);
      // Explicit initial/target values; don't infer a DC endpoint from a transient.
      insist(Math.abs(p[0][1]-spec.initial)<=spec.band,'Initial response not observed');
      if(type==='overshoot'){unit='%';val=Math.max(0,(spec.target>spec.initial?hi-spec.target:spec.target-lo)/span*100);}
      else {
        // Last exit of the specified target band followed by the entire
        // remaining observed window staying in band; not future settling.
        const lower=spec.target-spec.band,upper=spec.target+spec.band;
        insist(p.at(-1)[1]>=lower&&p.at(-1)[1]<=upper,'Response does not stay in band to the end');
        let k=n-2;while(k>=0&&p[k][1]>=lower&&p[k][1]<=upper)k--;
        insist(k>=0&&k<n-2,'Insufficient in-band observation tail');
        const [a,x]=p[k],[b,y]=p[k+1],threshold=x<lower?lower:upper;
        val=a+(b-a)*(threshold-x)/(y-x)-spec.window.start;unit='s';
        insist(duration-val>=spec.window.maxGap*5,'Insufficient observed settling dwell');
      }break;
    }
  }
  insist(finite(val),'Nonfinite measurement');
  return base(t,type,unit,val,spec.window);
}
export async function displayDecimate(t,expected,maxPoints) {
  t=await verifiedTrace(t,expected);
  insist(Number.isSafeInteger(maxPoints)&&maxPoints>=4&&maxPoints<=10000,'Invalid display point budget');
  const p=t.points,n=p.length;
  if(n<=maxPoints)return {format:'ohmspire-display-only-v1',points:p,rawHash:t.hash,rawCount:n,displayCount:n};
  const buckets=Math.floor((maxPoints-2)/2),indices=new Set([0,n-1]);
  // Partition the interior into disjoint contiguous buckets. Keep
  // first min and first max from each, preserving their actual timestamps.
  for(let k=0;k<buckets;k++){
    const start=1+Math.floor(k*(n-2)/buckets),stop=1+Math.floor((k+1)*(n-2)/buckets);
    let lo=start,hi=start;
    for(let i=start+1;i<stop;i++){if(p[i][1]<p[lo][1])lo=i;if(p[i][1]>p[hi][1])hi=i;}
    indices.add(lo);indices.add(hi);
  }
  const points=[...indices].sort((a,b)=>a-b).map(i=>p[i]);
  return {format:'ohmspire-display-only-v1',points,rawHash:t.hash,rawCount:n,displayCount:points.length};
}
// Comparison oracle is arithmetic only. It is not a production-qualified
// verifier. The independent registry is deliberately empty; callers cannot
// make up a bound and gain a mandatory PASS.
export function intervalRelation({low,high},{operator,lower,upper}) {
  insist(finite(low)&&finite(high)&&low<=high,'Invalid uncertainty interval');
  if(operator==='between'){
    insist(finite(lower)&&finite(upper)&&lower<=upper,'Invalid range');
    return low>=lower&&high<=upper?'CONTAINED':high<lower||low>upper?'DISJOINT':'OVERLAP';
  }
  if(operator==='atMost'){insist(finite(upper)&&lower===null,'Invalid upper limit');return high<=upper?'CONTAINED':low>upper?'DISJOINT':'OVERLAP';}
  if(operator==='atLeast'){insist(finite(lower)&&upper===null,'Invalid lower limit');return low>=lower?'CONTAINED':high<lower?'DISJOINT':'OVERLAP';}
  throw Error('Unsupported limit operator');
}
export const productionRegistry=Object.freeze({});
export function mandatoryLimit(target){
  insist(keys(target,['id','kind','unit','operator','lower','upper'])&&typeof target.id==='string'&&target.id.length>0&&target.id.length<=128&&typeof target.kind==='string'&&['V','A','W','s','Hz','%'].includes(target.unit),'Invalid typed mandatory target');
  intervalRelation({low:0,high:0},target);
  return {target:structuredClone(target),verdict:'UNSUPPORTED',reason:'No approved numerical uncertainty capability in the production registry'};
}

// Existing Studio receipts do not bind the separately executed probe bytes.
// This function is a descriptive adapter only, never an approval gate.
export async function probeTrace({graph,profile,receipt,expected,ref}) {
  insist(keys(expected,['revision','runId','deckHash','engineHash','profileId','version'])&&sha(expected.revision)&&sha(expected.deckHash)&&sha(expected.engineHash),'Missing run admission identity');
  insist(Object.keys(expected).every(k=>expected[k]===receipt[k])&&profile.id===expected.profileId&&profile.engineHash===expected.engineHash&&profile.version===expected.version&&await hash(profile.makeDeck())===expected.deckHash,'Stale or substituted simulation receipt');
  const row=graph.components.find(p=>p.ref===ref);
  const probe=profile.probes,part=probe?.parts[ref];
  insist(row&&part&&['resistor','vdc','capacitor','inductor'].includes(row.type)&&part.type===row.type&&stable(part.pins)===stable(row.pins),'Not an eligible two-terminal probe');
  const [positive,negative]=row.type==='vdc'?[row.pins.P,row.pins.N]:[row.pins.one,row.pins.two];
  insist(stable(part.across)===stable([positive,negative])&&part.currents.length===1&&part.current===part.currents[0],'Ambiguous terminal/current mapping');
  const current=probe.list[part.current];
  insist(current?.ref===ref&&current.kind==='current'&&current.unit==='A'&&current.sign===(row.type==='vdc'?-1:1),'Unknown current sign/direction');
  const data=receipt.probe;
  insist(data&&Array.isArray(data.time)&&data.time.length>=2&&data.time.length<=LIMIT&&keys(data.columns,profile.probeVectors),'Missing, extra or malformed probe columns');
  for(const col of Object.values(data.columns))insist(Array.isArray(col)&&col.length===data.time.length&&col.every(finite),'Incomplete probe');
  // Current column is raw ngspice current, not the display-sign flipped
  // value. Source raw current is into its positive terminal.
  const node=n=>{
    if(n==='0')return Array(data.time.length).fill(0);
    const e=probe.list[probe.nets[n]];
    insist(e?.kind==='node'&&e.net===n&&e.unit==='V'&&Object.hasOwn(data.columns,e.name),'Unknown node mapping');
    return data.columns[e.name];
  };
  const p=node(positive),n=node(negative),i=data.columns[current.name];
  insist(i,'Missing current observation');
  const path=profile.makeProbeDeck?'probe':'main';
  const common={revision:expected.revision,runId:expected.runId,deckHash:expected.deckHash,engineHash:expected.engineHash,version:expected.version,path};
  const v=await trace(data.time.map((t,j)=>[t,p[j]-n[j]]),'V',{...common,vector:ref+':V('+positive+','+negative+')'});
  const a=await trace(data.time.map((t,j)=>[t,i[j]]),'A',{...common,vector:ref+':I(in '+positive+', out '+negative+')'});
  return {ref,type:row.type,positive,negative,v,a,expectedV:v.provenance,expectedA:a.provenance,probeDeckBinding:profile.makeProbeDeck?'NOT_AVAILABLE_IN_EXISTING_RECEIPT':'SAME_MAIN_DECK'};
}
export async function signedPower(pair,w){
  // For two traces from one approved observation of a two-terminal branch,
  // same physical polarity, same run, same exact time grid.
  adherePair(pair);
  const v=await verifiedTrace(pair.v,pair.expectedV),a=await verifiedTrace(pair.a,pair.expectedA);
  insist(v.unit==='V'&&a.unit==='A'&&v.points.length===a.points.length&&v.points.every((p,i)=>p[0]===a.points[i][0]),'Different observation grids');
  const p=windowPoints(v.points,w),q=windowPoints(a.points,w);
  insist(p.length===q.length&&p.every((u,i)=>u[0]===q[i][0]),'Mismatched clipped grids');
  // Exact integral for the product of two linearly interpolated signals:
  // integral over segment = dt/6*(2*v0*i0+v0*i1+v1*i0+2*v1*i1).
  // Naive trapezoid over endpoint power is wrong for concurrent slopes.
  const energy=sum(p.slice(1).map(([t,v1],j)=>{
    const [s,v0]=p[j],i0=q[j][1],i1=q[j+1][1];
    return (t-s)*(2*v0*i0+v0*i1+v1*i0+2*v1*i1)/6;
  }));
  const mean=energy/(w.end-w.start);insist(finite(mean),'Power arithmetic overflow');
  return {ref:pair.ref,type:pair.type,positive:pair.positive,negative:pair.negative,unit:'W',absorbedAverageW:mean,deliveredAverageW:-mean,
    absorbedEnergyJ:energy,voltageTraceHash:v.hash,currentTraceHash:a.hash,window:structuredClone(w),status:descriptor,
    method:'signed passive convention, integrated product of piecewise-linear observed voltage/current',performanceVerdict:'NOT_TESTED',
    probeDeckBinding:pair.probeDeckBinding};
}
function adherePair(p){
  insist(keys(p,['ref','type','positive','negative','v','a','expectedV','expectedA','probeDeckBinding'])&&['resistor','vdc','inductor','capacitor'].includes(p.type)&&p.positive!==p.negative,'Invalid two-terminal pair');
  const x=p.expectedV,y=p.expectedA;
  insist(x&&y&&x.vector===p.ref+':V('+p.positive+','+p.negative+')'&&y.vector===p.ref+':I(in '+p.positive+', out '+p.negative+')','Terminal orientation mismatch');
  for(const k of ['revision','runId','deckHash','engineHash','path','version'])insist(x[k]===y[k],'Mixed evidence identities');
  insist(p.probeDeckBinding===(x.path==='probe'?'NOT_AVAILABLE_IN_EXISTING_RECEIPT':'SAME_MAIN_DECK'),'Unsupported deck binding claim');
}
export async function resistiveDelivery({graph,profile,receipt,expected,outputRef,window}){
  // Deliberately NOT a general converter efficiency metric. A one-source,
  // pure resistor network has no energy storage in this ideal model.
  const members=graph.components.filter(p=>p.type!=='ground');
  insist(members.filter(p=>p.type==='vdc').length===1&&members.every(p=>p.type==='vdc'||p.type==='resistor')&&members.some(p=>p.type==='resistor'&&p.ref===outputRef),'Only one-source pure resistive delivery fraction is supported');
  const powers=[];
  for(const m of members)powers.push(await signedPower(await probeTrace({graph,profile,receipt,expected,ref:m.ref}),window));
  const input=powers.find(p=>p.type==='vdc'),losses=powers.filter(p=>p.type==='resistor');
  insist(input.deliveredAverageW>1e-12&&losses.every(p=>p.absorbedAverageW>=0),'Invalid observed energy signs or zero input');
  const residual=Math.abs(sum(powers.map(p=>p.absorbedAverageW)));
  insist(residual<=1e-9+1e-6*input.deliveredAverageW,'Observed power balance is inconsistent');
  const output=losses.find(p=>p.ref===outputRef).absorbedAverageW;
  const fraction=output/input.deliveredAverageW;
  insist(finite(fraction)&&fraction>=0&&fraction<=1+1e-6,'Invalid observed delivery fraction');
  return {kind:'resistive-load-delivery-fraction',status:descriptor,performanceVerdict:'NOT_TESTED',inputW:input.deliveredAverageW,outputW:output,
    otherResistorW:sum(losses.filter(p=>p.ref!==outputRef).map(p=>p.absorbedAverageW)),fraction,residualW:residual,window:structuredClone(window),powers};
}
export function ratingWarning(power,rating){
  // A user/registry-supplied explicit rating may be compared descriptively;
  // a name such as "39 Ω" doesn't imply a particular watt rating.
  insist(power?.status===descriptor&&power.performanceVerdict==='NOT_TESTED'&&power.type==='resistor'&&finite(power.absorbedAverageW)&&power.absorbedAverageW>=0,'Unsupported power rating observation');
  if(rating===null)return {status:'RATING_UNKNOWN',ref:power.ref,message:'No traceable rating supplied; cannot assess overload.'};
  insist(keys(rating,['ref','kind','unit','value','provenance','conditions'])&&rating.ref===power.ref&&rating.kind==='maxAveragePower'&&rating.unit==='W'&&finite(rating.value)&&rating.value>0&&typeof rating.provenance==='string'&&rating.provenance.trim()&&typeof rating.conditions==='string'&&rating.conditions.trim(),'Missing or mismatched explicit rating provenance and conditions');
  return {status:power.absorbedAverageW>rating.value?'SAMPLED_OVER_LIMIT_WARNING':'NO_SAMPLED_OVER_LIMIT',ref:power.ref,
    valueW:power.absorbedAverageW,rating:structuredClone(rating),performanceVerdict:'NOT_TESTED',message:'Descriptive comparison only; rating conditions, physical peaks and uncertainty not qualified.'};
}
