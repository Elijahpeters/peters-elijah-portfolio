import test from 'node:test';
import assert from 'node:assert/strict';
import {ohmspireApi} from '../worker/ohmspire-api.js';

const origin='https://site.test';
const env={GEMINI_API_KEY:'test',OHMSPIRE_ATTEMPTS_PER_MODEL:'2',OHMSPIRE_CALL_TIMEOUT_MS:'2000',
  OHMSPIRE_MIN_CALL_MS:'500',OHMSPIRE_FALLBACK_RESERVE_MS:'0',OHMSPIRE_BACKOFF_MS:'0',OHMSPIRE_JITTER_MS:'0'};
async function request(home,envOverrides={}){
  const prompt='Why does a capacitor resist a sudden change in voltage?';
  const body=home?{conversation:[{role:'user',text:prompt}]}:{turns:[prompt]};
  const r=await ohmspireApi(new Request(origin+(home?'/ohmspire/api/chat':'/_preview/ask'),{
    method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)
  }),{...env,...envOverrides});
  assert.equal(r.status,200);
  return (await r.text()).trim().split('\n').map(JSON.parse).at(-1);
}

test('both chats distinguish rate limits, outage, and malformed replies without leaking upstream text',async t=>{
  let replies,calls;
  t.mock.method(globalThis,'fetch',async()=>{
    const next=replies[Math.min(calls++,replies.length-1)];
    if(next==='network')throw new TypeError('private upstream destination');
    if(next===200)return Response.json({status:'completed',output_text:'not JSON'});
    if(next===429)return new Response('private provider quota details',{status:429,headers:{'retry-after':'0'}});
    return new Response('private upstream response',{status:next});
  });
  for(const home of [true,false])for(const [sequence,code,message] of [
    [[429,503],503,/temporarily unavailable/],
    [[429],429,/too many requests/],
    [['network'],503,/temporarily unavailable/],
    [[200],502,/couldn’t finish its reply/],
  ]){
    replies=sequence;calls=0;
    const last=await request(home);
    assert.equal(last.code,code);
    assert.match(last.error,message);
    assert.doesNotMatch(last.error,/private|answer in time/);
    assert.equal(last.answer,undefined);
    assert.ok(calls>1);
  }
});

test('missing Retry-After does not masquerade as zero; provider retry delay still counts',async t=>{
  let response,calls;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return response();});
  for(const home of [true,false])for(const delay of [null,'0.001s']){
    response=()=>Response.json({error:{details:delay?[{retryDelay:delay}]:[]}}, {status:429});
    calls=0;
    const last=await request(home);
    assert.equal(last.code,429);
    assert.match(last.error,delay?/too many requests/:/reached its limit/);
    assert.equal(calls,delay?4:1);
  }
});

test('an actual deadline reports a timeout on both routes',async t=>{
  // Force the same native timeout signal to fire immediately, not a mock HTTP 503.
  t.mock.method(AbortSignal,'timeout',()=>AbortSignal.abort(new DOMException('Expired','TimeoutError')));
  t.mock.method(globalThis,'fetch',async(_url,{signal})=>signal.throwIfAborted());
  for(const home of [true,false]){
    const last=await request(home,{OHMSPIRE_MAX_CALLS:'1'});
    assert.equal(last.code,504);
    assert.match(last.error,/didn’t answer in time/);
    assert.doesNotMatch(last.error,/temporarily unavailable/);
  }
});
