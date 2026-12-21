import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const root=new URL('../public/ohmspire/',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');

function mount() {
 const listeners={},button={},callbacks={};
 const log={clientHeight:220,scrollHeight:600,top:0,
  get scrollTop(){return this.top;},
  set scrollTop(value){this.top=Math.min(value,this.scrollHeight-this.clientHeight);},
  addEventListener:(name,fn)=>{listeners[name]=fn;},
  focus:options=>{callbacks.focus=options.preventScroll;}};
 const latest={hidden:true,addEventListener:(event,fn)=>{button[event]=fn;}};
 const scope=vm.createContext({
  MutationObserver:class{constructor(fn){callbacks.mutate=fn;}observe(){}},
  ResizeObserver:class{constructor(fn){callbacks.resize=fn;}observe(){}},
 });
 vm.runInContext(read('assets/engine/chat-scroll.js'),scope);
 const send=scope.followOhmspireChat(log,latest);
 return {log,latest,send,scroll:top=>{log.scrollTop=top;listeners.scroll();},expand:n=>{log.scrollHeight+=n;callbacks.mutate();},resize:height=>{log.clientHeight=height;callbacks.resize();},jump:button.click,callbacks};
}
test('new turns stay above the composer on both pages without reversing history',()=>{
 for(const [page,script,log,box,send] of [
  ['index.html','landing','ask-out','ask','ask-go'],
  ['circuit-studio/index.html','ui','studio-ask-out','studio-ask','studio-ask-go'],
 ]){
  const h=read(page), js=read('assets/'+script+'.js');
  assert.ok(h.indexOf('chat-scroll.js')<h.indexOf(script+'.js'));
  assert.ok(h.indexOf('id="'+log+'"')<h.indexOf('id="'+box+'"'));
  assert.ok(h.indexOf('id="'+box+'"')<h.indexOf('id="'+send+'"'));
  assert.match(h,new RegExp('aria-controls="'+log+'" hidden'));
  assert.match(js,/out\.append\(/);
  assert.match(js,/followChat\?\.\(\)/);
 }
});
test('new replies and proposal updates follow the bottom when already reading there',()=>{
 const w=mount();
 assert.equal(w.log.scrollTop,380);
 w.expand(120);
 assert.equal(w.log.scrollTop,500);
 w.resize(200);
 assert.equal(w.log.scrollTop,520);
 assert.equal(w.latest.hidden,true);
});
test('scrolling back keeps older messages in view; Latest messages resumes following',()=>{
 const w=mount();
 w.scroll(90);
 w.expand(100);
 assert.equal(w.log.scrollTop,90);
 assert.equal(w.latest.hidden,false);
 w.jump();
 assert.equal(w.callbacks.focus,true);
 assert.equal(w.log.scrollTop,480);
 assert.equal(w.latest.hidden,true);
 w.expand(20);
 assert.equal(w.log.scrollTop,500);
});
test('sending from history resumes following; switching views does not reset history',()=>{
 const w=mount();
 w.scroll(30);
 w.resize(0);
 assert.equal(w.latest.hidden,true);
 w.resize(220);
 assert.equal(w.log.scrollTop,30);
 assert.equal(w.latest.hidden,false);
 w.send();w.expand(10);
 assert.equal(w.log.scrollTop,390);
});
