// Optional DOM contract test; not a substitute for the browser harness.
// Install test-only tools outside the portfolio:
// npm install --prefix /tmp/ohm-test-tools jsdom@26.1.0 @napi-rs/canvas@0.1.80
// From the portfolio root run:
// NODE_PATH=/tmp/ohm-test-tools/node_modules node scripts/check-ohmspire-dom.mjs [--blocked|--baseline]
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
GlobalFonts.registerFromPath('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf','AuditSans');
GlobalFonts.registerFromPath('/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf','AuditSans');
const root = process.cwd();
const baseline = process.argv.includes('--baseline');
const blocked = process.argv.includes('--blocked');
const file = path => baseline ? execFileSync('git',['show','b62a3241ed0a343bd279edae8733222c3fdb88b0:'+path],{cwd:root,maxBuffer:12_000_000}) : readFileSync(resolve(root,path));
const site = 'public/ohmspire/';
const prefix = site+'assets/engine/';
let studioHtml = file(site+'circuit-studio/index.html').toString();
// Engine-only regression fixture. There is no test mode in the visitor page.
if(!baseline){
 const [scripts,controls]=readFileSync(resolve(root,'scripts/fixtures/ohmspire-studio-engine.inc.html'),'utf8').split('<!-- WORKSPACE -->');
 studioHtml=studioHtml.replace('</head>',scripts+'</head>').replace('</section>\n<h1 class="studio-title">',controls+'</section>\n<h1 class="studio-title">');
}
const dom = new JSDOM(studioHtml, {
 url:'https://example.test/ohmspire/circuit-studio/', pretendToBeVisual:true, runScripts:'outside-only'
});
const w=dom.window, d=w.document, id=x=>d.getElementById(x);
try {
 Object.defineProperty(w.crypto,'subtle',{value:crypto.subtle});
 Object.assign(w,{TextEncoder, TextDecoder, structuredClone, matchMedia:()=>({matches:true}), ResizeObserver:class {observe(){} disconnect(){}}});
 w.Blob=Blob;
 w.HTMLCanvasElement.prototype.getContext=function(type){const ctx=createCanvas(this.width,this.height).getContext(type);return {set font(value){ctx.font=value.replace(/^\d+ /,weight=>Number(weight)>=600?'bold ':'').replace('system-ui','AuditSans')},measureText(text){return ctx.measureText(text)}};};
 let saved;
 w.URL.createObjectURL=blob=>{saved=blob;return 'blob:https://example.test/test';};
 w.URL.revokeObjectURL=()=>{};
 w.HTMLAnchorElement.prototype.click=function(){};
 w.Worker=class {
  constructor(url){
   this.scope=vm.createContext({
    console, crypto, TextEncoder, TextDecoder, URL, performance, structuredClone,
    WorkerGlobalScope:class {},location:{href:String(url)},
    postMessage:data=>setTimeout(()=>{if(!this.dead)this.onmessage?.({data:structuredClone(data)});},0),
    fetch:async name=>{assert.equal(name,'./ngspice.wasm');if(blocked)throw Error('Blocked for test');return {ok:true,arrayBuffer:async()=>Uint8Array.from(file(prefix+'ngspice.wasm')).buffer};},
    importScripts:(...files)=>files.forEach(f=>vm.runInContext(file(prefix+f.slice(2)).toString(),this.scope))
   });
   this.scope.self=this.scope;
   vm.runInContext(file(prefix+String(url).split('/').at(-1)).toString(),this.scope);
  }
  postMessage(data){setTimeout(()=>{if(!this.dead)this.scope.onmessage({data});},0);}
  terminate(){this.dead=true;}
 };
 for(const el of d.querySelectorAll('script[src]')){
  Object.defineProperty(d,'currentScript',{value:el,configurable:true});
  w.eval(file('public'+new URL(el.src).pathname).toString());
 }
 const wait=async cond=>{for(let i=0;i<500;i++){if(cond())return;await new Promise(r=>setTimeout(r,10));}throw Error('DOM condition timed out: '+id('fixture-notice').textContent+' '+id('studio-ask-out').textContent);};
 const select=async key=>{
  if(baseline){
   id('studio-ask').value=key==='series-rl'?'Simulate a series RL circuit':'bridge rectifier';
   id('studio-ask').dispatchEvent(new w.Event('input'));id('studio-ask-go').click();
   await wait(()=>!id('studio-ask-go').disabled&&id('panel').dataset.stage==='shown');return;
  }
  if(key==='series-rl')id('series-load').click();
  else {id('fixture').value=key;id('fixture').dispatchEvent(new w.Event('change'));}
  await wait(()=>d.querySelector('.workspace').dataset.integrity==='valid');
  id('panel').dataset.stage=d.querySelector('.workspace').dataset.stage='shown';
 };
 const json=async()=>{saved=null;d.querySelector('[data-export=json]').click();await wait(()=>saved);return JSON.parse(await saved.text());};
 await select('series-rl');
 if(blocked){
  await wait(()=>id('series-status').textContent.includes('could not start'));
  const untouched=await json();
  assert.equal(untouched.simulation_status,'not_run');
  assert.equal(Object.hasOwn(untouched,'simulation_startup_error'),false);
  id('series-run').click();
  assert.equal(id('sim-state').textContent,'Failed');
  const attempted=await json();
  assert.deepEqual(attempted,{...untouched,simulation_startup_error:'solver_unavailable'});
  assert.equal(Object.hasOwn(attempted,'simulation_provenance'),false);
  assert.equal(id('sim-line').getAttribute('points'),'');
  console.log('PASS: startup failure displays Failed and no completed-run provenance is recorded');
 }else{
  await wait(()=>id('workbar').querySelector('.pill').dataset.run==='not_run');
  assert.equal((await json()).simulation_status,'not_run');
  id('series-run').click();
  await wait(()=>id('sim-state').textContent==='Complete');
  assert.equal(id('sim-n').textContent,'1011');
  assert.equal(id('sim-i').textContent,'153.808');
  assert.equal((await json()).simulation_status,'completed');
  assert.ok(id('sim-line').getAttribute('points'));
  id('graph-request').dispatchEvent(new w.Event('input'));
  assert.equal(id('simcard').hidden,true,'the invalidated graph must not show its old simulation');
  assert.equal(id('sim-line').getAttribute('points'),'');
  id('fixture-restore').click();
  await wait(()=>!id('fixture-export').hidden);
  assert.equal((await json()).simulation_status,'not_run');
  await select('bridge');
  assert.equal(id('workbar').querySelector('.pill').dataset.run,'schematic_only');
  id('series-run').click();
  assert.equal(id('sim-state').textContent,'Not available');
  assert.equal((await json()).simulation_status,'not_supported');
  console.log('PASS: real DOM contracts + compiler/gate + real WASM + exports + stale-result clearing');
 }
}finally {w.close();}
