'use strict';
// Experimental only. Not included by any public page. One grounded ideal
// source with explicit small-signal excitation, passive RLC graph, log sweep.
(() => {
  const policy='grounded-passive-rlc-ac-v2';
  const engineHash='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018';
  const version='ngspice-47';
  const compilerVersion='ohmspire-ac-compiler-v2';
  const numericPolicy='ac-nodal-crosscheck-v1';
  const format='ohmspire-ac-result-v2';
  const enc=new TextEncoder();
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const keys=(x,required)=>plain(x)&&Object.keys(x).length===required.length&&required.every(k=>Object.hasOwn(x,k));
  const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
  const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x)),b=>b.toString(16).padStart(2,'0')).join('');
  const eq=(a,b)=>stable(a)===stable(b);
  const validHex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  const bounded=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
  const identifier=x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{0,23}$/.test(x)&&x!=='SCHEMATIC_RETURN';
  const specs={resistor:['Ω',1,1e6,'R'],capacitor:['F',1e-12,1e-3,'C'],inductor:['H',1e-6,1,'L'],vdc:['V',0,24,'V']};
  const prefix={'':1,k:1e3,m:1e-3,'µ':1e-6,n:1e-9};
  function value(part){
    const [unit,min,max,letter]=specs[part.type];
    const m=part.value.match(new RegExp('^(\\d+(?:\\.\\d+)?) ([kmµn]?)'+unit+'$'));
    // Don't round the requested graph values or accept extra unit tokens.
    assert(m&&part.ref.toUpperCase().startsWith(letter),'Invalid signed value, unit or reference');
    const n=Number(m[1])*prefix[m[2]];
    assert(bounded(n,min,max),'Component lies outside experimental AC domain');
    return n;
  }
  function normalizeAnalysis(a){
    const modeFields={dec:'pointsPerDecade',oct:'pointsPerOctave',lin:'points'};
    assert(plain(a)&&Object.hasOwn(modeFields,a.sweep),'Unknown AC frequency sweep');
    const field=modeFields[a.sweep];
    assert(keys(a,['mode','sweep','startHz','stopHz',field,'sourceRef','magnitudeV','phaseDeg','inputNet','outputNet']),'Invalid AC analysis shape');
    assert(a.mode==='ac','Invalid analysis mode');
    assert(Number.isSafeInteger(a.startHz)&&Number.isSafeInteger(a.stopHz)&&bounded(a.startHz,1,1e6)&&bounded(a.stopHz,1,1e6)&&a.stopHz>a.startHz,'Invalid AC frequency bounds');
    let decades=0,count;
    if(a.sweep==='lin'){
      assert(Number.isSafeInteger(a.points)&&bounded(a.points,2,301),'Linear sweep requires 2–301 total points');
      count=a.points;
    }else{
      const base=a.sweep==='dec'?10:2;
      let stop=a.startHz;
      while(stop<a.stopHz&&decades<20){stop*=base;decades++;}
      assert(stop===a.stopHz&&decades>=1,'Experimental log sweep requires exact whole-span decades or octaves');
      assert(Number.isSafeInteger(a[field])&&bounded(a[field],5,50),'Points per logarithmic interval must be 5–50');
      count=decades*a[field]+1;
      assert(count<=301,'AC total-frequency budget exceeded');
    }
    assert(bounded(a.magnitudeV,0.01,10)&&bounded(a.phaseDeg,-180,180),'Invalid AC magnitude or phase');
    assert(identifier(a.inputNet)&&(a.outputNet==='0'||identifier(a.outputNet))&&a.outputNet!=='0','Invalid measurement node');
    return {analysis:structuredClone(a),decades,count};
  }
  function checkDomain(graph,a){
    const {analysis,decades,count}=normalizeAnalysis(a);
    assert(graph.schema===1&&graph.mode==='schematic-only'&&!Object.hasOwn(graph,'transientStopUs'),'Invalid graph analysis mode or conflicting transient settings');
    assert(Array.isArray(graph.components)&&graph.components.length>=3&&graph.components.length<=13,'AC pilot limited to one source, 1–11 passive parts and one ground');
    const sources=[],passives=[],nodes=new Set(['0']);let grounds=0;
    for(const p of graph.components){
      assert(keys(p,['ref','type','value','pins']),'Unknown parameter or model in AC graph');
      if(p.type==='ground'){assert(eq(p.pins,{REF:'0'})&&p.value==='0 V','Invalid ground');grounds++;continue;}
      assert(Object.hasOwn(specs,p.type),'Unsupported AC component');
      assert(p.type==='vdc'?keys(p.pins,['P','N']):keys(p.pins,['one','two']),'Invalid terminals');
      const [x,y]=p.type==='vdc'?[p.pins.P,p.pins.N]:[p.pins.one,p.pins.two];
      assert(x!==y&&[x,y].every(n=>n==='0'||identifier(n)),'Invalid or shorted AC terminals');
      nodes.add(x);nodes.add(y);
      const row={ref:p.ref,type:p.type,x,y,value:value(p)};
      (p.type==='vdc'?sources:passives).push(row);
    }
    assert(grounds===1&&sources.length===1&&passives.length>=1,'Exactly one grounded ideal source and ground are required');
    const source=sources[0];
    assert(source.y==='0'&&source.x===analysis.inputNet&&source.ref===analysis.sourceRef,'AC input must be the approved positive source terminal');
    assert(nodes.has(analysis.outputNet)&&nodes.size<=11,'Output does not exist or AC node budget exceeded');
    // All nodes must have a DC path to an imposed potential. Capacitors are open
    // in DC; inductors are shorts. This conservative restriction avoids floating bias.
    const dc=new Set(['0',source.x]);
    for(let n=0;n<nodes.size;n++)for(const r of passives)if(r.type!=='capacitor'){
      if(dc.has(r.x))dc.add(r.y);if(dc.has(r.y))dc.add(r.x);
    }
    assert(dc.size===nodes.size,'Floating DC network not qualified for AC');
    // An ideal inductor at DC is a short. Refuse cycles of ideal shorts,
    // including a path across the prescribed voltage source.
    const parent=new Map([...nodes].map(n=>[n,n]));
    const root=n=>parent.get(n)===n?n:root(parent.get(n));
    parent.set(source.x,'0');
    for(const r of passives.filter(p=>p.type==='inductor')){
      const x=root(r.x),y=root(r.y);
      assert(x!==y,'Ideal inductor/source loop not supported');parent.set(x,y);
    }
    return {analysis,decades,count,source,passives:passives.sort((x,y)=>x.ref<y.ref?-1:1),nodes:[...nodes].filter(x=>x!=='0').sort()};
  }
  async function plan(candidate,analysis,bank){
    assert(keys(candidate,['svg','project'])&&typeof candidate.svg==='string'&&enc.encode(candidate.svg).length<=180000,'Missing schematic candidate');
    const saved=structuredClone(candidate);analysis=structuredClone(analysis);
    // Structural mapping is independently rechecked on every worker invocation.
    const {design}=globalThis.createSchematicGraphAdmission(bank).admit(saved.project);
    const domain=checkDomain(design,structuredClone(analysis));
    analysis=domain.analysis;
    const {source,passives,nodes,count}=domain;
    const revision=await digest(stable({project:saved.project,svg:saved.svg,model:null,deck:null}));
    // Fixed generated aliases avoid reserved identifiers / SPICE injection.
    const net=n=>n==='0'?'0':'n'+(nodes.indexOf(n)+1);
    const lines=['Ohmspire passive AC v1',
      'VEX '+net(source.x)+' 0 DC '+source.value.toString()+' AC '+analysis.magnitudeV.toString()+' '+analysis.phaseDeg.toString(),
      ...passives.map((p,i)=>specs[p.type][3]+(i+1)+' '+net(p.x)+' '+net(p.y)+' '+p.value.toString()),
      '.control','set wr_singlescale','set wr_vecnames','option numdgt=16',
      'ac '+analysis.sweep+' '+(analysis.pointsPerDecade??analysis.pointsPerOctave??analysis.points)+' '+analysis.startHz+' '+analysis.stopHz];
    const vectors=[];
    nodes.forEach((n,i)=>{const v='v('+net(n)+')',r='re'+(i+1),j='im'+(i+1);
      lines.push('let '+r+' = real('+v+')','let '+j+' = imag('+v+')');vectors.push(r,j);});
    lines.push('wrdata /ac.dat '+vectors.join(' '),'.endc','.end','');
    const deck=lines.join('\n');
    const deckHash=await digest(deck);
    const manifest={policy,compilerVersion,numericPolicy,engineHash,version,revision,graphHash:await digest(stable(design)),analysis:domain.analysis,deckHash,
      symbolPolicyHash:await digest(stable(bank)),netMap:Object.fromEntries(nodes.map(n=>[n,net(n)])),
      elementMap:Object.fromEntries([[source.ref,'VEX'],...passives.map((p,i)=>[p.ref,specs[p.type][3]+(i+1)])]),columns:['frequency',...vectors],count};
    const approval={...manifest,digest:await digest(stable(manifest))};
    return {candidate:saved,domain,deck,approval};
  }
  function expectedFrequency(a,i){return a.sweep==='lin'?a.startHz+(a.stopHz-a.startHz)*i/(a.points-1):a.startHz*Math.pow(a.sweep==='oct'?2:10,i/(a.pointsPerOctave??a.pointsPerDecade));}
  function decodeTable(raw,approval){
    assert(typeof raw==='string'&&enc.encode(raw).length>=1&&enc.encode(raw).length<=524288,'AC data exceeds byte budget');
    const [header,...rows]=raw.trim().split(/\r?\n/);
    assert(eq(header.trim().toLowerCase().split(/\s+/),approval.columns)&&rows.length===approval.count,'Incorrect frequency columns or sample count');
    return rows.map(row=>row.trim().split(/\s+/).map(x=>{
      assert(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x),'Malformed AC number');
      const n=Number(x);assert(Number.isFinite(n),'Non-finite AC result');return n;
    }));
  }
  // Independent complex KCL check uses original graph values, not SPICE deck.
  const add=([a,b],[c,d])=>[a+c,b+d],sub=([a,b],[c,d])=>[a-c,b-d],
    mul=([a,b],[c,d])=>[a*c-b*d,a*d+b*c],abs=x=>Math.hypot(...x);
  function admittance(p,f){
    const w=2*Math.PI*f;
    return p.type==='resistor'?[1/p.value,0]:p.type==='capacitor'?[0,w*p.value]:[0,-1/(w*p.value)];
  }
  const div=(a,b)=>{const q=b[0]**2+b[1]**2;return mul(a,[b[0]/q,-b[1]/q]);};
  // Independent dense complex nodal solution (not ngspice and not the emitted deck).
  // A numerical cross-check, not a mathematical uncertainty certificate.
  function independentNodal(d,f,vin){
    const unknown=d.nodes.filter(n=>n!==d.source.x),n=unknown.length;
    const m=unknown.map(()=>Array.from({length:n+1},()=>[0,0]));
    for(const part of d.passives){
      const y=admittance(part,f);
      for(const [node,other] of [[part.x,part.y],[part.y,part.x]]){
        const i=unknown.indexOf(node);if(i<0)continue;
        m[i][i]=add(m[i][i],y);
        const j=unknown.indexOf(other);
        if(j>=0)m[i][j]=sub(m[i][j],y);
        else if(other===d.source.x)m[i][n]=add(m[i][n],mul(y,vin));
      }
    }
    for(const row of m){const scale=Math.max(...row.slice(0,n).map(abs));
      assert(scale>0&&Number.isFinite(scale),'Singular AC nodal reference');
      for(let k=0;k<=n;k++)row[k]=row[k].map(v=>v/scale);}
    for(let k=0;k<n;k++){
      let pivot=k;for(let j=k+1;j<n;j++)if(abs(m[j][k])>abs(m[pivot][k]))pivot=j;
      assert(abs(m[pivot][k])>1e-9,'AC nodal reference is ill-conditioned');
      [m[k],m[pivot]]=[m[pivot],m[k]];
      for(let j=k+1;j<n;j++){const w=div(m[j][k],m[k][k]);
        for(let q=k;q<=n;q++)m[j][q]=sub(m[j][q],mul(w,m[k][q]));}
    }
    const u=Array(n);
    for(let i=n-1;i>=0;i--){
      let rhs=m[i][n];for(let j=i+1;j<n;j++)rhs=sub(rhs,mul(m[i][j],u[j]));
      u[i]=div(rhs,m[i][i]);assert(u[i].every(Number.isFinite),'Non-finite AC nodal reference');}
    return new Map(unknown.map((x,i)=>[x,u[i]]));
  }
  function validateTable(table,p){
    const {approval:a,domain:d}=p;
    assert(Array.isArray(table)&&table.length===a.count,'Incomplete AC table');
    let prev=0,maxKclResidual=0;
    const nodes=d.nodes,ang=a.analysis.phaseDeg*Math.PI/180;
    const expectedInput=[a.analysis.magnitudeV*Math.cos(ang),a.analysis.magnitudeV*Math.sin(ang)];
    const data=table.map((row,i)=>{
      assert(Array.isArray(row)&&row.length===a.columns.length&&row.every(Number.isFinite),'Corrupted AC row');
      const f=row[0],expected=expectedFrequency(a.analysis,i);
      assert(f>prev&&Math.abs(f-expected)<=1e-10*expected,'Missing, repeated or altered frequency sample');prev=f;
      const volts=new Map([['0',[0,0]],...nodes.map((n,k)=>[n,[row[1+k*2],row[2+k*2]]])]);
      assert([...volts.values()].every(v=>abs(v)<=1e5),'AC result exceeds bounded voltage');
      const vin=volts.get(a.analysis.inputNet),out=volts.get(a.analysis.outputNet);
      assert(abs(sub(vin,expectedInput))<=1e-9*Math.max(1,a.analysis.magnitudeV),'Source phasor mismatch');
      for(const [node,reference] of independentNodal(d,f,expectedInput))
        assert(abs(sub(volts.get(node),reference))<=1e-9+2e-7*abs(reference),'Independent AC nodal reference mismatch');
      for(const n of nodes){
        if(n===d.source.x)continue;
        let sum=[0,0],scale=0;
        for(const part of d.passives){if(part.x!==n&&part.y!==n)continue;
          const y=admittance(part,f);
          const pair=mul(y,sub(volts.get(n),volts.get(part.x===n?part.y:part.x)));
          sum=add(sum,pair);scale+=abs(pair);
        }
        const residual=abs(sum);maxKclResidual=Math.max(maxKclResidual,residual);
        assert(residual<=1e-11+1e-8*scale,'Independent AC KCL check failed');
      }
      // Ratio is well defined because the approved excitation is nonzero.
      const den=vin[0]**2+vin[1]**2;
      const h=mul(out,[vin[0]/den,-vin[1]/den]);const mag=abs(h);
      return {frequencyHz:f,inputRealV:vin[0],inputImagV:vin[1],outputRealV:out[0],outputImagV:out[1],
        transferReal:h[0],transferImag:h[1],magnitude:mag,gainDb:mag>1e-14?20*Math.log10(mag):null,
        phaseDeg:mag>1e-14?Math.atan2(h[1],h[0])*180/Math.PI:null};
    });
    return {data,maxKclResidual};
  }
  async function verifyRequest(request,bank){
    assert(keys(request,['candidate','analysis','approval','runId'])&&Number.isSafeInteger(request.runId)&&request.runId>0,'Invalid AC run identity');
    const p=await plan(request.candidate,request.analysis,bank);
    assert(validHex(request.approval?.digest)&&eq(p.approval,request.approval),'AC approval or deck binding changed');
    return p;
  }
  async function receipt(request,table,bank){
    request=structuredClone(request);table=structuredClone(table);
    const p=await verifyRequest(request,bank);
    const {data,maxKclResidual}=validateTable(table,p);
    return {format,runId:request.runId,approval:p.approval,table,tableHash:await digest(stable(table)),data,maxKclResidual,
      status:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED'};
  }
  async function accept(request,result,bank){
    request=structuredClone(request);result=structuredClone(result);
    assert(keys(result,['format','runId','approval','table','tableHash','data','maxKclResidual','status','performanceVerdict'])&&result.format===format&&result.runId===request.runId,'Wrong AC result identity or mode');
    const recomputed=await receipt(request,result.table,bank);
    assert(eq(recomputed,result),'Altered AC receipt or result');
    return structuredClone(recomputed);
  }
  function csv(result){
    const fields=['frequencyHz','inputRealV','inputImagV','outputRealV','outputImagV','transferReal','transferImag','magnitude','gainDb','phaseDeg'];
    return [fields.join(','),...result.data.map(row=>fields.map(f=>row[f]===null?'':row[f]).join(',')),''].join('\n');
  }
  globalThis.ohmspireAC=Object.freeze({plan,verifyRequest,decodeTable,receipt,accept,csv,digest,stable,policy,engineHash,version});
})();
