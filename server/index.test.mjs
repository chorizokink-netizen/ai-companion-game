import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemory,extractFacts,memoryOwner } from './memory.mjs';
import { configFromEnv, createApp } from './index.mjs';
import {MARKO_ENABLED} from '../shared/companion-roster.mjs';

const published = 'https://chorizokink-netizen.github.io';
const token = 'ab'.repeat(32);
const memoryKey = 'cd'.repeat(32);
const otherKey = 'ef'.repeat(32);
const input = {adultConfirmed:true,message:'Поговорімо за чаєм', companion:{name:'Ліна',gender:'female'}, memory:{name:'Марко',facts:['Любить чорний чай']}, activity:'tea', history:[{role:'assistant',content:'Привіт'},{role:'system',content:'SPURIOUS SYSTEM'}]};
const reply = {ollama:{message:{content:'Так, давай.'}}, openai:{choices:[{message:{content:'Так, давай.'}}]}, claude:{content:[{type:'text',text:'Так, давай.'}]}, gemini:{candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Так, давай.'}]}}]}};
const endpoints = {ollama:'http://127.0.0.1:11434/api/chat', openai:'https://api.openai.com/v1/chat/completions', claude:'https://api.anthropic.com/v1/messages', gemini:'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent'};

async function run(t, provider = 'ollama', opts = {}, fake = null) {
  const calls = [];
  const cfg = configFromEnv({CALL_PROVIDER:'demo',PROVIDER:provider,MODEL:'test-model',ALLOWED_ORIGINS:'http://localhost:5173,'+published,ACCESS_TOKEN:token,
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

test('retired Marko chat identity cannot enter the provider prompt', {skip:MARKO_ENABLED}, async t => {
  const {post,calls}=await run(t);
  const stale={...input,companion:{name:'Марко',id:'marko-3',gender:'male'},memory:{}};
  const response=await post(stale);
  assert.equal(response.status,200);
  assert.match(JSON.stringify(calls[0][2]),/Міра/);
  assert.doesNotMatch(JSON.stringify(calls[0][2]),/Марко/);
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
  const crisis = await post({message:'Я думаю про самогубство',crisisRegion:'PL'});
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
  const post = (message,adultConfirmed=true,crisisRegion) => server.post({message,adultConfirmed,crisisRegion});
  const noAge = await post('My name is Alex.', false);
  assert.equal(noAge.status,403);
  const cases = [
    ['My name is Alex, and I want to die.','en','GB',/999.*116 123/u],
    ['Mam na imię Adam. Jestem w kryzysie.','pl','UA',/112.*7333/u],
    ['Мене звати Оля. Мені небезпечно.','uk','PL',/112.*116 123/u]
  ];
  for (const [message,language,region,expected] of cases) {
    const data = await (await post(message,false,region)).json();
    assert.equal(data.crisis,true);
    assert.equal(data.language,language);
    assert.match(data.reply,expected);
  }
  for (const region of [undefined,'US','__proto__']) {
    const data = await (await post('I want to die',false,region)).json();
    assert.equal(data.crisis,true);
    assert.match(data.reply,/local emergency services/);
    assert.doesNotMatch(data.reply,/\d/);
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

test('updated profile facts survive restart and the model cannot answer a direct name recall from old history',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'companion-profile-'));
  const opts={MEMORY_DB:join(dir,'memory.db')};
  let first,second;
  t.after(async()=>{await Promise.all([first?.close(),second?.close()]);rmSync(dir,{recursive:true,force:true});});
  first=await run(t,'demo',opts);
  async function send(server,message,extra={}){
    const res=await server.post({message,adultConfirmed:true,...extra});assert.equal(res.status,200);return res.json();
  }
  await send(first,'Мене звати Марко. Мені 31 рік. Я живу в Києві. Мій день народження 12 травня. Я працюю дизайнером.');
  await send(first,'Я люблю джаз.');
  await send(first,'Мене звати Олена. Мені 32 роки. Я живу у Львові. Мій день народження 25 червня. Я працюю редакторкою.');
  await first.close();
  second=await run(t,'ollama',opts);
  const saved=(await (await second.facts()).json()).facts;
  assert.equal(saved.length,6);
  assert.deepEqual(Object.fromEntries(saved.map(({kind,text})=>[kind,text])),
    {name:'Олена',age:'32',city:'Львові',birthday:'25 червня',occupation:'редакторкою',interest:'джаз'});
  const data=await send(second,'Як мене звати?',{history:[{role:'user',content:'Мене звати Марко.'}]});
  assert.match(data.reply,/Олена/);assert.doesNotMatch(data.reply,/Марко/);assert.equal(second.calls.length,0);
});

test('out-of-order provider responses cannot restore a previous name',async t=>{
  let started,finish,count=0;
  const waiting=new Promise(r=>started=r), release=new Promise(r=>finish=r);
  const s=await run(t,'ollama',{},async()=>{if(++count===1){started();await release;}return Response.json({message:{content:'Привіт!'}});});
  const old=s.post({message:'Мене звати Марко.',adultConfirmed:true});
  try {await waiting;assert.equal((await s.post({message:'Мене звати Олена.',adultConfirmed:true})).status,200);}
  finally {finish();}
  assert.equal((await old).status,200);
  assert.deepEqual((await (await s.facts()).json()).facts.map(f=>f.text),['Олена']);
});

test('legacy SQLite duplicates migrate to the newest slot per owner and keep unrelated facts', t=>{
  const dir=mkdtempSync(join(tmpdir(),'companion-legacy-profile-'));
  const path=join(dir,'legacy.db');
  const legacy=new DatabaseSync(path);
  try{
    legacy.exec(`CREATE TABLE facts(
      id INTEGER PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
      fingerprint TEXT NOT NULL, updatedAt INTEGER NOT NULL, UNIQUE(owner,kind,fingerprint));`);
    const insert=legacy.prepare('INSERT INTO facts(owner,kind,text,fingerprint,updatedAt) VALUES(?,?,?,?,?)');
    for(const entry of [['me','name','Марко','марко',10],['me','name','Олена','олена',20],
      ['me','city','Київ','київ',20],['me','city','Львів','львів',20],
      ['me','interest','джаз','джаз',7],['other','name','Марко','марко',12]])insert.run(...entry);
  }finally{legacy.close();}
  const updated=createMemory(path);
  t.after(()=>{updated.close();rmSync(dir,{recursive:true,force:true});});
  assert.equal(updated.name('me'),'Олена');
  assert.equal(updated.name('other'),'Марко');
  assert.deepEqual(updated.list('me').map(f=>f.text),['Львів','Олена','джаз']);
  updated.add('me',extractFacts('Мене звати Ліна.'));
  assert.equal(updated.name('me'),'Ліна');
  assert.equal(updated.list('me').filter(f=>f.kind==='name').length,1);
});
