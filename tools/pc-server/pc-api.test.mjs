import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configFromEnv } from '../../server/index.mjs';
import { createPcApp, healthUrl, loadConfig, probe } from './pc-api.mjs';

const origin = 'https://chorizokink-netizen.github.io';
const token = 'a'.repeat(64);
const auth = { Authorization: 'Bearer ' + token, Origin: origin };
const env = { ACCESS_TOKEN: token, ALLOWED_ORIGINS: origin, PROVIDER: 'ollama',
  MODEL: 'qwen3:4b-instruct-2507-q4_K_M', OLLAMA_URL: 'http://127.0.0.1:11434',
  MAX_REQUESTS_PER_MINUTE: '3', MEMORY_DB: ':memory:' };

test('only the local dotenv determines access; missing token refuses startup', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'tykho-env-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, '.env');
  await writeFile(file, '\uFEFFPORT=8787\nALLOWED_ORIGINS=' + origin + '\n');
  assert.throws(() => loadConfig(file), /ACCESS_TOKEN/);
  const old = process.env.ACCESS_TOKEN;
  try {
    process.env.ACCESS_TOKEN = 'f'.repeat(64);
    await writeFile(file, 'ALLOWED_ORIGINS=' + origin + '\nACCESS_TOKEN=' + token + '\n');
    assert.equal(loadConfig(file).token, token);
  } finally {
    if (old === undefined) delete process.env.ACCESS_TOKEN; else process.env.ACCESS_TOKEN = old;
  }
});

test('PC configuration refuses nonlocal provider modes and mappings', async t => {
  const dir=await mkdtemp(join(tmpdir(),'tykho-pc-config-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'.env');
  const baseline='ALLOWED_ORIGINS='+origin+'\nACCESS_TOKEN='+token+'\n';
  for(const disallowed of ['PROVIDER=demo','OLLAMA_URL=http://localhost:11434','OLLAMA_URL=http://127.0.0.1:8080']){
    await writeFile(file,baseline+disallowed+'\n');
    assert.throws(()=>loadConfig(file),/requires Ollama/);
  }
  await writeFile(file,baseline+'PROVIDER=ollama\nOLLAMA_URL=http://127.0.0.1:11434\n');
  assert.equal(loadConfig(file).host,'127.0.0.1');
});

test('loopback API: CORS, token, age gate, Ukrainian provider request and global 429', async t => {
  let tick = 0, calls = 0;
  const config = configFromEnv(env);
  const app = createPcApp(config, async (url, opts) => {
    calls++;
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    const sent = JSON.parse(opts.body);
    assert.equal(sent.model, env.MODEL);
    assert.ok(sent.messages.some(m => m.content === 'Привіт! Як справи?'));
    return Response.json({message:{content:'Привіт! У мене все добре.'}});
  }, () => tick);
  app.listen(0, config.host);
  await once(app, 'listening');
  t.after(() => new Promise(resolve => {app.close(resolve);app.closeAllConnections();}));
  assert.equal(app.address().address, '127.0.0.1');
  const base = 'http://127.0.0.1:' + app.address().port;
  const request = (path, options) => fetch(base + path, options);
  for (let i=0;i<5;i++) {
    assert.equal((await request('/api/health')).status, 401);
    assert.equal((await request('/api/chat', {method:'POST', headers:{...auth, Authorization:'Bearer '+'b'.repeat(64)}})).status,401);
  }
  const deniedOrigin = await request('/api/health', {headers:{...auth,Origin:'https://example.net'}});
  assert.equal(deniedOrigin.status,403);
  const preflight = await request('/api/chat', {method:'OPTIONS',headers:{Origin:origin}});
  assert.equal(preflight.status,204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal(await probe({ ...config, port: app.address().port }), true);
  const body = (adultConfirmed) => ({ method:'POST', headers:{...auth,'Content-Type':'application/json'},
    body:JSON.stringify({message:'Привіт! Як справи?',language:'uk',adultConfirmed})});
  assert.equal((await request('/api/chat', body(false))).status,403);
  const reply = await request('/api/chat', body(true));
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(), {reply:'Привіт! У мене все добре.',mode:'live',language:'uk'});
  assert.equal(calls,1);
  const limited = await request('/api/health', {headers:auth});
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get('retry-after'),'60');
  assert.equal(limited.headers.get('access-control-allow-origin'),origin);
  tick = 60_001;
  assert.equal((await request('/api/health',{headers:auth})).status,200);
});

test('probe accepts only the generated HTTPS origin and never follows redirects', async () => {
  const valid = 'https://blue-door.trycloudflare.com';
  assert.equal(healthUrl({port:8787},valid).href,valid+'/api/health');
  for(const url of ['http://blue-door.trycloudflare.com','https://trycloudflare.com.evil.test',
    'https://user@blue-door.trycloudflare.com','https://blue-door.trycloudflare.com:9443','https://blue-door.trycloudflare.com/path']) {
    assert.throws(() => healthUrl({},url));
  }
  let n = 0;
  const ok = await probe({token},valid,async (url, options) => {
    assert.equal(url.href,valid+'/api/health');
    assert.equal(options.redirect,'error');
    return ++n===1 ? new Response(null,{status:401}) : Response.json({ok:options.headers.Authorization==='Bearer '+token});
  });
  assert.equal(ok,true);
});
