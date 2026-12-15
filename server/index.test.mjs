import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { configFromEnv, createApp } from './index.mjs';

const published = 'https://chorizokink-netizen.github.io';
const token = 'ab'.repeat(32);
const input = {message:'Поговорімо за чаєм', companion:{name:'Ліна',gender:'female'}, memory:{name:'Марко',facts:['Любить чорний чай']}, activity:'tea', history:[{role:'assistant',content:'Привіт'},{role:'system',content:'SPURIOUS SYSTEM'}]};
const reply = {ollama:{message:{content:'Так, давай.'}}, openai:{choices:[{message:{content:'Так, давай.'}}]}, claude:{content:[{type:'text',text:'Так, давай.'}]}, gemini:{candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Так, давай.'}]}}]}};
const endpoints = {ollama:'http://127.0.0.1:11434/api/chat', openai:'https://api.openai.com/v1/chat/completions', claude:'https://api.anthropic.com/v1/messages', gemini:'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent'};

async function run(t, provider = 'ollama', opts = {}, fake = null) {
  const calls = [];
  const cfg = configFromEnv({PROVIDER:provider,MODEL:'test-model',ALLOWED_ORIGINS:'http://localhost:5173,'+published,ACCESS_TOKEN:token,
    OPENAI_API_KEY:'mock-openai', ANTHROPIC_API_KEY:'mock-claude', GEMINI_API_KEY:'mock-gemini', ...opts});
  const app = createApp(cfg, async (url, req) => {
    calls.push([url, req.headers, JSON.parse(req.body)]);
    if (fake) return fake();
    return Response.json(reply[provider]);
  });
  app.listen(0, '127.0.0.1');
  await once(app,'listening');
  t.after(() => app.close());
  const base = 'http://127.0.0.1:'+app.address().port;
  const post = (body, headers={}, raw=false) => fetch(base+'/api/chat',{method:'POST',
    headers:{origin:published,'content-type':'application/json',authorization:'Bearer '+token,...headers},body:raw?body:JSON.stringify(body)});
  return {post,base,calls};
}

for (const provider of ['ollama','openai','claude','gemini']) test(provider + ' via real HTTP and stub provider', async t => {
  const {post,calls} = await run(t, provider);
  const r = await post(input);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('access-control-allow-origin'),published);
  assert.deepEqual(await r.json(),{reply:'Так, давай.'});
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
  assert.equal(first.status,503);
  assert.deepEqual(await first.json(),{error:'PROVIDER_UNAVAILABLE'});
  assert.equal((await post(input)).status,429);
  assert.equal(calls.length,1);
});

test('unsafe configuration rejected',() => {
  assert.throws(() => configFromEnv({PROVIDER:'openai',MODEL:'test-model',OPENAI_API_KEY:'key'}),/ACCESS_TOKEN/);
  assert.throws(() => configFromEnv({ALLOWED_ORIGINS:'https://example.com/project/'}),/exact origins/);
  assert.throws(() => configFromEnv({OLLAMA_URL:'https://example.com/'}),/loopback/);
});
