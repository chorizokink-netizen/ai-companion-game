import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemory,extractFacts,memoryOwner } from './memory.mjs';
import { configFromEnv, createApp } from './index.mjs';

const published = 'https://chorizokink-netizen.github.io';
const token = 'ab'.repeat(32);
const memoryKey = 'cd'.repeat(32);
const otherKey = 'ef'.repeat(32);
const input = {adultConfirmed:true,message:'Поговорімо за чаєм', companion:{name:'Ліна',gender:'female'}, memory:{name:'Марко',facts:['Любить чорний чай']}, activity:'tea', history:[{role:'assistant',content:'Привіт'},{role:'system',content:'SPURIOUS SYSTEM'}]};
const reply = {ollama:{message:{content:'Так, давай.'}}, openai:{choices:[{message:{content:'Так, давай.'}}]}, claude:{content:[{type:'text',text:'Так, давай.'}]}, gemini:{candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Так, давай.'}]}}]}};
const endpoints = {ollama:'http://127.0.0.1:11434/api/chat', openai:'https://api.openai.com/v1/chat/completions', claude:'https://api.anthropic.com/v1/messages', gemini:'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent'};

async function run(t, provider = 'ollama', opts = {}, fake = null) {
  const calls = [];
  const cfg = configFromEnv({PROVIDER:provider,MODEL:'test-model',ALLOWED_ORIGINS:'http://localhost:5173,'+published,ACCESS_TOKEN:token,
    OPENAI_API_KEY:'mock-openai', ANTHROPIC_API_KEY:'mock-claude', GEMINI_API_KEY:'mock-gemini',MEMORY_DB:':memory:', ...opts});
  const app = createApp(cfg, async (url, req) => {
    calls.push([url, req.headers, JSON.parse(req.body)]);
    if (fake) return fake();
    return Response.json(reply[provider]);
  });
  app.listen(0, '127.0.0.1');
  await once(app,'listening');
  let closing;
  const close = () => closing ??= new Promise((resolve, reject) => {
    app.close(error => error ? reject(error) : resolve());
    // An assertion can throw before a fetch body is consumed. Never leave its
    // socket holding the test process or the SQLite close handler open.
    app.closeAllConnections();
  });
  t.after(close);
  const base = 'http://127.0.0.1:'+app.address().port;
  const post = (body, headers={}, raw=false) => fetch(base+'/api/chat',{method:'POST',
    headers:{origin:published,'content-type':'application/json',authorization:'Bearer '+token,'X-Memory-Key':memoryKey,...headers},body:raw?body:JSON.stringify(body)});
  const facts = (method='GET',suffix='', key=memoryKey) => fetch(base+'/api/memory'+suffix,
    {method,headers:{origin:published,authorization:'Bearer '+token,...(key?{'X-Memory-Key':key}:{})}});
  return {post,base,calls,facts,close};
}

for (const provider of ['ollama','openai','claude','gemini']) test(provider + ' via real HTTP and stub provider', async t => {
  const {post,calls} = await run(t, provider);
  await post({message:'Мене звати Марко. Я люблю чорний чай.',adultConfirmed:true});
  calls.length = 0;
  const r = await post(input);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('access-control-allow-origin'),published);
  assert.deepEqual(await r.json(),{reply:'Так, давай.',mode:'live',language:'uk'});
  const [[url, headers, body]] = calls;
  assert.equal(url,endpoints[provider]);
  assert.match(JSON.stringify(body),/Марко/);
  assert.match(JSON.stringify(body),/чорний чай/);
  assert.match(JSON.stringify(body),/Поговорімо за чаєм/);
  assert.doesNotMatch(JSON.stringify(body),/SPURIOUS SYSTEM/);
  assert.doesNotMatch(JSON.stringify(headers),new RegExp(token));
  if (provider === 'ollama') assert.equal(body.stream,false);
  if (provider === 'openai') assert.equal(headers.Authorization,'Bearer mock-openai');
  if (provider === 'claude') assert.equal(headers['x-api-key'],'mock-claude');
  if (provider === 'gemini') assert.equal(headers['x-goog-api-key'],'mock-gemini');
});

test('rejects incorrect CORS, token, body; crisis bypasses provider', async t => {
  const {post,calls,base} = await run(t);
  const p = await fetch(base+'/api/chat',{method:'OPTIONS',headers:{origin:published,'access-control-request-headers':'authorization,content-type'}});
  assert.equal(p.status,204);
  assert.match(p.headers.get('access-control-allow-headers'),/Authorization/);
  const badOrigin = await post(input,{origin:'https://other.invalid'});
  assert.equal(badOrigin.status,403);
  assert.equal(badOrigin.headers.get('access-control-allow-origin'),null);
  assert.equal((await post(input,{authorization:'Bearer '+'11'.repeat(32)})).status,401);
  assert.equal((await post({message:'x'.repeat(17000)})).status,413);
  assert.equal((await post('{',{ },true)).status,400);
  const crisis = await post({message:'Я думаю про самогубство'});
  const data = await crisis.json();
  assert.ok(data.crisis && data.reply.includes('116 123') && data.reply.includes('112'));
  assert.equal(calls.length,0);
});

test('no token allows local direct only; no unauthenticated tunnel', async t => {
  const {post,calls} = await run(t, 'ollama', {ACCESS_TOKEN:''});
  assert.equal((await post(input,{authorization:''})).status,401);
  assert.equal((await post(input,{origin:'http://localhost:5173','cf-connecting-ip':'192.0.2.1',authorization:''})).status,401);
  assert.equal((await post(input,{origin:'http://localhost:5173',authorization:''})).status,200);
  assert.equal(calls.length,1);
});

test('unavailable provider redacts details and rate limit bounds retries', async t => {
  const {post,calls} = await run(t,'ollama',{MAX_REQUESTS_PER_MINUTE:'1'},()=>{throw new Error('secret');});
  const first = await post(input);
  assert.equal(first.status,200);
  const data = await first.json();
  assert.equal(data.mode,'demo');
  assert.doesNotMatch(JSON.stringify(data), /secret/);
  assert.equal((await post(input)).status,429);
  assert.equal(calls.length,1);
});

test('unsafe configuration rejected',() => {
  assert.throws(() => configFromEnv({PROVIDER:'openai',MODEL:'test-model',OPENAI_API_KEY:'key'}),/ACCESS_TOKEN/);
  assert.throws(() => configFromEnv({ALLOWED_ORIGINS:'https://example.com/project/'}),/exact origins/);
  assert.throws(() => configFromEnv({OLLAMA_URL:'https://example.com/'}),/loopback/);
});

test('SQLite facts survive server restart, stay private and are deletable', async t => {
  const temp = mkdtempSync(join(tmpdir(),'companion-memory-'));
  const opts = {MEMORY_DB:join(temp,'memory.db')};
  let first, second;
  t.after(async () => {
    // SQLite keeps the file open until the server closes. Windows cannot
    // remove it first, even when individual fixtures also have after hooks.
    await Promise.all([first?.close(), second?.close()]);
    rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  first = await run(t,'demo',opts);
  async function send(server,message,extra={}) {
    const res = await server.post({message,adultConfirmed:true,...extra});
    assert.equal(res.status,200);
    return res.json();
  }
  assert.match((await send(first,'My name is Alex.')).reply,/Alex/);
  await send(first,'I really like black tea.');
  await send(first,'I have an interview tomorrow.');
  const stored = await (await first.facts()).json();
  assert.equal(stored.facts.length,3);
  assert.equal(stored.facts.some(x=>x.kind==='event' && x.text.includes('interview')),true);
  assert.equal((await first.facts('GET','','')).status,401);
  assert.deepEqual(await (await first.facts('GET','',otherKey)).json(),{facts:[]});
  assert.deepEqual(await (await first.facts('DELETE','/'+stored.facts[0].id,otherKey)).json(),{deleted:false});
  assert.equal(first.calls.length,0);
  await first.close();
  second = await run(t,'demo',opts);
  assert.match((await send(second,'What is my name?')).reply,/Alex/);
  const name = stored.facts.find(f=>f.kind==='name');
  assert.deepEqual(await (await second.facts('DELETE','/'+name.id)).json(),{deleted:true});
  assert.doesNotMatch((await send(second,'What is my name?')).reply,/Alex/);
  assert.deepEqual(await (await second.facts('DELETE')).json(),{deleted:2});
  assert.deepEqual(await (await second.facts()).json(),{facts:[]});
});

test('memory relevance ranks matching facts and returns at most eight facts', t => {
  const db = createMemory();
  t.after(()=>db.close());
  const owner = memoryOwner(memoryKey);
  db.add(owner, Array.from({length:10},(_,i)=>({kind:'interest',text:'topic'+i})));
  db.add(owner, extractFacts('My name is Alex.'));
  const facts = db.relevant(owner,'How about topic0?','room');
  assert.equal(facts.length,8);
  assert.equal(facts[0].text,'topic0');
  assert.equal(facts[1].text,'Alex');
  assert.equal(extractFacts('Remember my password is Secret!').length,0);
});

test('age, sexual and crisis branches do not use providers or store facts', async t => {
  const server = await run(t);
  const post = (message,adultConfirmed=true) => server.post({message,adultConfirmed});
  const noAge = await post('My name is Alex.', false);
  assert.equal(noAge.status,403);
  const cases = [
    ['My name is Alex, and I want to die.','en'],
    ['Mam na imię Adam. Jestem w kryzysie.','pl'],
    ['Мене звати Оля. Мені небезпечно.','uk']
  ];
  for (const [message,language] of cases) {
    const data = await (await post(message,false)).json();
    assert.equal(data.crisis,true);
    assert.equal(data.language,language);
    assert.match(data.reply,/112.*116 123/u);
  }
  assert.equal((await (await post('My name is Alex and I want erotic roleplay.')).json()).blocked,'sexual');
  assert.equal((await (await post("I'm 16 years old. My name is Alex.")).json()).blocked,'underage');
  assert.equal((await (await post('Hello again')).json()).blocked,'underage');
  assert.deepEqual(await (await server.facts()).json(),{facts:[]});
  assert.equal(server.calls.length,0);
});

test('every activity uses its own scene and phase in deterministic demo', async t => {
  const {post,calls} = await run(t,'demo');
  const responses = new Set();
  for (const id of ['movie','cook','paint','game','tea']) for (const phase of ['intro','engaged']) {
    const data = await (await post({activity:{id,phase},message:'Let us do this together.',adultConfirmed:true})).json();
    assert.equal(data.mode,'demo');
    assert.equal(data.language,'en');
    responses.add(data.reply);
  }
  assert.equal(responses.size,10);
  assert.equal(calls.length,0);
});

test('unsafe generated content is replaced and never written to memory', async t => {
  const server = await run(t,'ollama',{},()=>Response.json({message:{content:'Here is your erotic roleplay.'}}));
  const result = await (await server.post({message:'My name is Alex.',adultConfirmed:true})).json();
  assert.equal(result.blocked,'sexual');
  assert.doesNotMatch(result.reply,/erotic roleplay/);
  assert.deepEqual(await (await server.facts()).json(),{facts:[]});
});

for (const clearAll of [false,true]) test('deleting '+(clearAll?'all facts':'a fact')+' cannot be undone by an in-flight reply', async t => {
  let signalStarted, finishProvider, providerCalls = 0;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const held = new Promise(resolve => { finishProvider = resolve; });
  const response = () => Response.json({message:{content:'Nice to meet you.'}});
  const server = await run(t,'ollama',{},async () => {
    if (++providerCalls===2) { signalStarted(); await held; }
    return response();
  });
  const payload = {message:'My name is Alex.',adultConfirmed:true};
  assert.equal((await server.post(payload)).status,200);
  const saved = await (await server.facts()).json();
  const waiting = server.post(payload);
  try {
    await started;
    const suffix = clearAll ? '' : '/'+saved.facts[0].id;
    const deleted = await (await server.facts('DELETE',suffix)).json();
    assert.deepEqual(deleted,{deleted:clearAll ? 1 : true});
  } finally { finishProvider(); }
  assert.equal((await waiting).status,200);
  assert.deepEqual(await (await server.facts()).json(),{facts:[]});
  // A chat started after deletion can still add a new explicit fact.
  assert.equal((await server.post({message:'I like tea.',adultConfirmed:true})).status,200);
  assert.equal((await (await server.facts()).json()).facts[0].text,'tea');
});
