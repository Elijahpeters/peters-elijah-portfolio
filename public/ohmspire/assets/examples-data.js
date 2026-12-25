'use strict';
// Guided examples and the case library. Every expected number is worked by hand
// from the formula shown; tests/ohmspire-examples.test.mjs runs each netlist in
// the shipped ngspice 47 and checks it lands there.
{
const rc=(title,c)=>'* '+title+'\nV1 IN 0 DC 5\nR1 IN OUT 1k\nC1 OUT 0 '+c+'\n.tran 10u 5m\n.end';
const divider=(title,r1,r2,load)=>'* '+title+'\nV1 IN 0 DC 9\nR1 IN OUT '+r1+'\nR2 OUT 0 '+r2+(load?'\nRL OUT 0 '+load:'')+'\n.tran 10u 1m\n.end';
const rlc=(title,r)=>'* '+title+'\nV1 IN 0 DC 5\nR1 IN A '+r+'\nL1 A OUT 10m\nC1 OUT 0 1u\n.tran 5u 5m\n.end';
const guided=[
 {id:'rc-charge',title:'Charging a capacitor through a resistor',netlist:rc('RC charging','1u'),
  learn:'The capacitor voltage follows 5 × (1 − e^(−t/RC)), with RC = 1 ms.',
  checks:[{net:'OUT',at:0.001,value:3.1606,unit:'V',tolerance:0.02,label:'OUT after one time constant (1 ms)',formula:'5 × (1 − e^−1)'},
   {net:'OUT',at:'end',value:4.9663,unit:'V',tolerance:0.02,label:'OUT at 5 ms',formula:'5 × (1 − e^−5)'}],
  limit:'Ideal resistor and capacitor. A real capacitor has leakage, series resistance and a wide value tolerance.'},
 {id:'divider',title:'A voltage divider',netlist:divider('Voltage divider','2k','1k'),
  learn:'With no load, OUT = 9 V × R2 / (R1 + R2).',
  checks:[{net:'OUT',at:'end',value:3,unit:'V',tolerance:0.005,label:'OUT',formula:'9 × 1k / 3k'}],
  limit:'Ideal resistors, no load on OUT.'},
 {id:'rl-rise',title:'Current rising in an inductor',netlist:'* RL current rise\nV1 IN 0 DC 10\nR1 IN A 100\nL1 A 0 10m\n.tran 1u 500u\n.end',
  learn:'The node between them falls as 10 × e^(−t·R/L), with L/R = 100 µs.',
  checks:[{net:'A',at:0.0001,value:3.6788,unit:'V',tolerance:0.06,label:'Voltage across the inductor after 100 µs',formula:'10 × e^−1'}],
  limit:'Ideal inductor with no winding resistance or core saturation.'},
 {id:'rlc-ring',title:'Ringing in a series RLC',netlist:rlc('Series RLC ringing','10'),
  learn:'With 10 Ω the circuit is lightly damped (ζ = 0.05), so OUT overshoots the 5 V supply.',
  checks:[{net:'OUT',at:'max',value:9.272,unit:'V',tolerance:0.1,label:'First peak of OUT',formula:'5 × (1 + e^(−πζ/√(1−ζ²)))'}],
  limit:'Ideal parts. Real winding resistance would lower the peak.'}
];
const cases=[
 {id:'slow-rc',title:'The filter that never gets there',problem:'A 100 µF capacitor was fitted where 1 µF was meant. In 5 ms OUT barely moves.',
  original:{netlist:rc('RC with 100u by mistake','100u'),check:{net:'OUT',at:'end',value:0.2439,unit:'V',tolerance:0.01}},
  corrected:{netlist:rc('RC corrected to 1u','1u'),check:{net:'OUT',at:'end',value:4.9663,unit:'V',tolerance:0.02}}},
 {id:'loaded-divider',title:'The divider that sags under load',problem:'2 kΩ and 1 kΩ give 3 V with nothing connected. With a 1 kΩ load it drops to 1.8 V. Lower resistor values hold it near 2.8 V, at the cost of more current.',
  original:{netlist:divider('Loaded divider','2k','1k','1k'),check:{net:'OUT',at:'end',value:1.8,unit:'V',tolerance:0.005}},
  corrected:{netlist:divider('Stiffer divider','200','100','1k'),check:{net:'OUT',at:'end',value:2.8125,unit:'V',tolerance:0.005}}},
 {id:'ringing',title:'Overshoot from too little damping',problem:'With 10 Ω the output swings to about 9.3 V on a 5 V supply. With 200 Ω (ζ = 1) it rises to 5 V without overshoot.',
  original:{netlist:rlc('Underdamped RLC','10'),check:{net:'OUT',at:'max',value:9.272,unit:'V',tolerance:0.1}},
  corrected:{netlist:rlc('Critically damped RLC','200'),check:{net:'OUT',at:'max',value:5,unit:'V',tolerance:0.02}}}
];
const all=Object.create(null);
for(const g of guided)all[g.id]=g;
for(const c of cases){all[c.id+'-original']={id:c.id+'-original',title:c.title+' (original)',netlist:c.original.netlist,checks:[{...c.original.check,at:c.original.check.at,label:'OUT, original',formula:'see the case notes'}],limit:'Ideal parts.'};
 all[c.id+'-corrected']={id:c.id+'-corrected',title:c.title+' (corrected)',netlist:c.corrected.netlist,checks:[{...c.corrected.check,label:'OUT, corrected',formula:'see the case notes'}],limit:'Ideal parts.'};}
globalThis.ohmspireExamples=Object.freeze({guided,cases,all});
}
