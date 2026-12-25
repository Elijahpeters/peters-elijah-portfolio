'use strict';
{
const E=globalThis.ohmspireExamples,L=globalThis.ohmspireLab,list=document.getElementById('examples-list');
if(E&&L&&list){
const {el,eng}=L;
const open=(id,text)=>el('a',{class:'btn outline',href:'../circuit-studio/?guide='+encodeURIComponent(id)},text);
const netlist=text=>el('details',{},el('summary',{},'Netlist'),el('pre',{tabIndex:0},text));
list.replaceChildren(el('h2',{},'Guided examples'),...E.guided.map(g=>el('article',{class:'case'},el('h3',{},g.title),el('p',{},g.learn),
 el('ul',{},...g.checks.map(c=>el('li',{},c.label+': '+eng(c.value,c.unit)+' ('+c.formula+'), expect the run within '+eng(c.tolerance,c.unit)+'.'))),
 el('p',{class:'lab-note'},g.limit),netlist(g.netlist),open(g.id,'Open in Studio'))),
 el('h2',{},'Case library: a fault and its fix'),...E.cases.map(c=>el('article',{class:'case'},el('h3',{},c.title),el('p',{},c.problem),
 el('p',{},'OUT by hand: '+eng(c.original.check.value,'V')+' before the fix, '+eng(c.corrected.check.value,'V')+' after it.'),
 netlist(c.original.netlist),el('p',{},open(c.id+'-original','Open the original'),' ',open(c.id+'-corrected','Open the corrected one')),netlist(c.corrected.netlist))));
}
}
