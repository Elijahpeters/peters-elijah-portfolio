import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const ui=readFileSync(new URL('../public/ohmspire/assets/ui.js',import.meta.url),'utf8');
const start=ui.indexOf('const $=id=>');
const end=ui.indexOf("\n{\nconst app=document.querySelector('.studio-app'),card=");
const studio=ui.slice(start,end);
class Element{
  children=[]; dataset={}; style={}; validity={}; listeners={}; value=''; text='';
  constructor(tag){this.tag=tag;}
  set textContent(v){this.replaceChildren();this.text=v;}
  get textContent(){return this.text+this.children.map(el=>el.textContent).join('');}
  get lastElementChild(){return this.children.at(-1);}
  setAttribute(){} focus(){}
  addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);}
  fire(k){for(const fn of this.listeners[k]??[])fn({isTrusted:true});}
  remove(){if(this.parent){const p=this.parent;p.children.splice(p.children.indexOf(this),1);this.parent=null;}}
  append(...nodes){for(let el of nodes){if(typeof el==='string'){const t=new Element('#text');t.text=el;el=t;}el.remove();el.parent=this;this.children.push(el);}}
  replaceChildren(...nodes){for(const el of [...this.children])el.remove();this.text='';this.append(...nodes);}
  contains(x){return this===x||this.children.some(el=>el.contains(x));}
  insertBefore(el,target){el.remove();el.parent=this;this.children.splice(this.children.indexOf(target),0,el);}
  find(fn){if(fn(this))return this;for(const el of this.children){const r=el.find(fn);if(r)return r;}}
  querySelector(sel){if(sel==='[data-studio-retry]')return this.find(el=>'studioRetry' in el.dataset);}
}
function setup(){
  const ids=Object.fromEntries(['studio-ask','studio-ask-go','studio-ask-out','series-unavailable'].map(k=>[k,new Element('div')]));
  const app=new Element('main'), calls=[], pending=[], generated=[];
  let clears=0;
  vm.runInNewContext(studio,{
    document:{getElementById:k=>ids[k]??null,querySelector:()=>app,querySelectorAll:()=>[],createElement:t=>new Element(t)},
    addEventListener(){}, matchMedia:()=>({matches:false}), setTimeout(){return 1;}, clearTimeout(){}, TextEncoder, AbortController,
    MutationObserver:class {observe(){} disconnect(){}},
    ohmspireCircuitInput:{parseGraph:g=>g},
    ohmspireAssistant:{available:()=>true,ask(turns,previous,signal,options){calls.push({turns:[...turns],previous,signal,options});return new Promise((resolve,reject)=>pending.push({resolve,reject}));}},
    createStudioGeneration:()=>({chatContext(){return app.dataset.runContext??null;},clear(){clears++;app.dataset.circuit='';},generate(x){generated.push(x);app.dataset.circuit='verified';}})
  });
  const box=ids['studio-ask'],out=ids['studio-ask-out'];
  return {box,out,app,calls,pending,generated,clears:()=>clears,
    send(t){box.value=t;box.fire('input');ids['studio-ask-go'].fire('click');},
    button(t){return out.find(e=>e.tag==='button'&&e.textContent===t);}
  };
}
const proposal=(title='Loaded divider')=>{
  const parts=[{ref:'VDrive',type:'vdc',value:'7 V'},{ref:'RFeed',type:'resistor',value:'11 kΩ'}];
  return {kind:'proposal',title,parts,graph:{title,components:parts},message:title+' proposal'};
};
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('timeout and retry preserve the approved circuit, draft and complete follow-up context',async()=>{
  const h=setup();
  h.send('Make a 7 V divider with an 11k feed resistor.');
  h.pending[0].resolve(proposal());await flush();
  h.button('Approve and generate').fire('click');
  h.app.dataset.waveform='original trace';
  const prompt='Could you make the next version a little more challenging?';
  h.send(prompt);
  h.box.value='unsent draft';h.box.fire('input');
  assert.equal(h.calls[1].signal.aborted,false);
  h.pending[1].reject(new Error('Ohmspire is busy right now and didn’t answer in time. Try again in a minute.'));
  await flush();
  assert.match(h.out.textContent,/Loaded divider proposal/);
  assert.match(h.out.textContent,/didn’t answer in time/);
  assert.equal(h.app.dataset.circuit,'verified');
  assert.equal(h.app.dataset.waveform,'original trace');
  assert.equal(h.clears(),0);
  h.button('Try again').fire('click');
  assert.deepEqual(h.calls[2].turns,h.calls[1].turns);
  assert.equal(h.calls[2].previous.title,'Loaded divider');
  assert.equal(h.box.value,'unsent draft');
  h.pending[2].resolve(proposal('Buffered divider'));await flush();
  assert.match(h.out.textContent,/Buffered divider proposal/);
  assert.equal(h.generated.length,1,'new proposal still requires approval');
  h.out.lastElementChild.find(e=>e.tag==='button'&&e.textContent==='Approve and generate').fire('click');
  assert.equal(h.generated.length,2);
});

test('a superseded reply cannot replace the active review card or pollute context',async()=>{
  const h=setup();
  h.send('Try an unloaded passive filter.');
  h.send('Instead, make a divider for a bench sensor.');
  assert.equal(h.calls[0].signal.aborted,true);
  h.pending[0].resolve(proposal('Stale filter'));await flush();
  h.pending[1].resolve(proposal('Sensor divider'));await flush();
  assert.doesNotMatch(h.out.textContent,/Stale filter/);
  assert.match(h.out.textContent,/Sensor divider proposal/);
  h.send('What voltage should I expect at its output?');
  assert.deepEqual(h.calls[2].turns,['Instead, make a divider for a bench sensor.','What voltage should I expect at its output?']);
  assert.equal(h.calls[2].previous.title,'Sensor divider');
});

test('a calculation follow-up sends the active run independently of a pending draft',async()=>{
  const h=setup();
  h.send('Make a test network around an 8 V rail.');
  h.pending[0].resolve(proposal('Active divider'));await flush();
  h.button('Approve and generate').fire('click');
  h.app.dataset.runContext={components:[{ref:'RFeed',value:'12 kΩ'}],simulation:{traces:[{net:'SENSE',final:2}]}};
  h.send('Show me how you got the number at SENSE.');
  assert.equal(h.calls[1].options.studioContext.simulation.traces[0].final,2);
  h.pending[1].resolve({kind:'chat',message:'SENSE is 2 V.'});await flush();
  h.send('Now give me a second design.');
  h.pending[2].resolve(proposal('Unapproved alternative'));await flush();
  h.send('What was the voltage on the actual drawing again?');
  assert.equal(h.calls[3].previous.title,'Unapproved alternative');
  assert.equal(h.calls[3].options.studioContext.components[0].value,'12 kΩ');
  assert.equal(h.generated.length,1);
});
