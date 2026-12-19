'use strict';
(() => {
const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const approved=globalThis.studioSeriesRL;
const signature=stable(approved.graph);
const elements={
  vdc:[['P','N'], /^([1-9][0-9]*) V$/,1],
  resistor:[['one','two'], /^([1-9][0-9]*) Ω$/,1],
  inductor:[['one','two'], /^([1-9][0-9]*) µH$/,1e-6]
};
function makeDeck(graph){
  if(stable(graph)!==signature)throw Error('No qualified analysis for this circuit graph');
  const lines=['Series RL: ideal DC startup from zero inductor current'];
  for(const part of graph.components){
    if(part.type==='ground')continue;
    const [pins,rule,scale]=elements[part.type];
    const n=Number(part.value.match(rule)[1]);
    const val=scale===1?String(n):n+'u';
    lines.push([part.ref,...pins.map(p=>part.pins[p]),...(part.type==='vdc'?['DC']:[]),val,...(part.type==='inductor'?['IC=0']:[])].join(' '));
  }
  return lines.concat(['.control','set wr_singlescale','set wr_vecnames','option numdgt=16','tran 0.10u 100u 0 0.10u uic','wrdata /waveforms.dat i(LSTORE)','.endc','.end','']).join('\n');
}
const id='series-rl-transient-v1';
const version='ngspice-47';
const engineHash='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018';
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
globalThis.createSeriesRLProfile=()=>Object.freeze({
  id,version,engineHash,hash,admits:graph=>stable(graph)===signature,makeDeck,input:JSON.stringify(approved,null,2)
});
})();
