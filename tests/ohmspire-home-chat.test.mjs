import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ohmspireApi } from '../worker/ohmspire-api.js';
const endpoint = 'https://site.test/ohmspire/api/chat';
const request = (conversation, headers = {}) => new Request(endpoint, {
  method: 'POST',
  headers: { origin: 'https://site.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
  body: JSON.stringify({ conversation }),
});
const one = text => [{ role: 'user', text }];
const env = { GEMINI_API_KEY: 'test', OHMSPIRE_BACKOFF_MS: '0', OHMSPIRE_JITTER_MS: '0' };
const lines = async response => (await response.text()).trim().split('\n').map(JSON.parse);

test('chat validates history and same-origin JSON before calling the provider', async () => {
  assert.equal((await ohmspireApi(request(one('Hey'), { origin: 'https://elsewhere.test' }), env)).status, 403);
  assert.equal((await ohmspireApi(request(one('Hey'), { 'content-type': 'text/plain' }), env)).status, 415);
  assert.equal((await ohmspireApi(request([{ role: 'assistant', text: 'Hey' }]), env)).status, 400);
  assert.equal((await ohmspireApi(request(one('a'.repeat(2001))), env)).status, 400);
  assert.equal((await ohmspireApi(request(one('Hey')), {})).status, 503);
  const limit = { limit: async () => ({ success: false }) };
  assert.equal((await ohmspireApi(request(one('Hey')), { ...env, OHMSPIRE_LIMIT: limit })).status, 429);
});
test('homepage uses its own schema and preserves conversation; routing copy is controlled by the app', async t => {
  const cases = [
    ['Hey, what can I do here?', {kind:'chat',message:'Ask me about electronics.'}, {kind:'chat',message:'Ask me about electronics.'}],
    ['Why do people put vias around a board edge?', {kind:'chat',message:'They can help with shielding.'}, {kind:'chat',message:'They can help with shielding.'}],
    ['Can we build that now?', {kind:'circuit',message:'An arbitrary URL',brief:'Design a 1.5 kHz high-pass filter with a 47 nF capacitor.'}, {kind:'circuit',message:'Taking you to Circuit Studio…',brief:'Design a 1.5 kHz high-pass filter with a 47 nF capacitor.'}],
    ['Route a PCB for that schematic.', {kind:'pcb',message:'I finished routing it.'}, {kind:'pcb',message:'PCB Studio isn’t available yet. We can still talk through your board here.'}],
  ];
  let mock;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body=JSON.parse(options.body);
    assert.deepEqual(JSON.parse(body.input), {conversation:mock.history});
    assert.equal(body.store,false);
    assert.deepEqual(body.response_format.schema.properties.kind.enum,['chat','circuit','pcb']);
    return Response.json({status:'completed',output_text:JSON.stringify(mock.model)});
  });
  for (const [prompt,model,expected] of cases) {
    const history=[...one('The target is 1.5 kHz and I have a 47 nF capacitor.'),{role:'assistant',text:'That could be a high-pass filter.'},...one(prompt)];
    mock={history,model};
    const events=await lines(await ohmspireApi(request(history),env));
    assert.equal(events[0].progress,'reading');
    assert.deepEqual(events.at(-1).answer,expected);
  }
});
test('tab-local handoff is bounded, single-use, and expires', () => {
  const data=new Map(); let time=1000;
  const ctx={ Date:{now:()=>time},sessionStorage:{setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k),removeItem:k=>data.delete(k)} };
  vm.runInNewContext(readFileSync('public/ohmspire/assets/engine/studio-handoff.js','utf8'),ctx);
  const handoff=ctx.ohmspireStudioHandoff;
  assert.equal(handoff.save('a'.repeat(2001)),false);
  assert.equal(handoff.save('Design that RC filter using 47 nF.'),true);
  assert.equal(handoff.consume(),'Design that RC filter using 47 nF.');
  assert.equal(handoff.consume(),null);
  handoff.save('Design an inductor test circuit.');
  time+=120001;
  assert.equal(handoff.consume(),null);
});

test('a first-turn design handoff passes the original request, not a model-invented circuit', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    status:'completed', output_text:JSON.stringify({kind:'circuit',message:'Sure',brief:'Build a 555 timer with an LED.'}),
  }));
  for (const prompt of ['Pick something for me to build.', 'Build a 2.2 kΩ/47 nF high-pass filter.', 'Elige un circuito para mí.']) {
    const events=await lines(await ohmspireApi(request(one(prompt)),env));
    assert.deepEqual(events.at(-1).answer,{kind:'circuit',message:'Taking you to Circuit Studio…',brief:prompt});
  }
});

test('both chat routes accept distinct contextual replies without routing or generating a circuit', async t => {
  const studio = turns => new Request('https://site.test/_preview/ask', {
    method: 'POST',
    headers: {origin:'https://site.test','sec-fetch-site':'same-origin','content-type':'application/json'},
    body: JSON.stringify({turns}),
  });
  let reply;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body=JSON.parse(options.body);
    assert.match(body.system_instruction,/there is no fixed introduction/);
    assert.match(body.system_instruction,/using the conversation's context/);
    assert.match(body.system_instruction,/identity or capability question.*stays in chat/);
    return Response.json({status:'completed',output_text:JSON.stringify({kind:'chat',message:reply})});
  });
  const cases = [
    [request(one('Hello, who am I talking to?')), 'I’m Ohmspire. I can help you make sense of electronics.'],
    [request([...one('I’m new to capacitors.'),{role:'assistant',text:'What are you working on?'},...one('What can you do for this lab?')]), 'I can walk you through charging a capacitor and help you set up a simulation.'],
    [studio(['Can you tell me what you are?']), 'You’re chatting with Ohmspire, your electronics assistant.'],
    [studio(['I’m studying inductors.', '¿Me puedes explicar qué puedes hacer aquí?']), 'Puedo explicar cómo se comporta una bobina y ayudarte a estudiar su respuesta.'],
  ];
  for(const [req,answer] of cases){
    reply=answer;
    const events=await lines(await ohmspireApi(req,env));
    const result=events.at(-1).answer;
    assert.equal(result.kind,'chat');
    assert.equal(result.message,reply);
    assert.equal(result.brief,undefined);
    assert.equal(result.graph,undefined);
  }
});
