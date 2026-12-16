import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { configFromEnv, createApp } from '../index.mjs';
import { PAGES_ORIGIN } from './tunnel.mjs';

const token = 'Aa1-_'.repeat(10);
const auth = {origin:PAGES_ORIGIN, authorization:'Bearer '+token};
const turn = {adultConfirmed:true, language:'uk', message:'Мене звати Олена.', callId:'a'.repeat(32)};
const voiceOptions = {engine:'browser',audio:null,durationMs:null,visemes:[],timing:'none'};
const config = options => configFromEnv({
  PROVIDER:'demo', CALL_PROVIDER:'demo', CALL_TUNNEL_TOKEN:token,
  MEMORY_DB:'... should never be opened in pairing mode ...',
  ALLOWED_ORIGINS:'https://not-pages.example', ...options
});

async function start(t, opts={}) {
  const app = createApp(config(opts.env), undefined,{voice:opts.voice ?? {synthesize:async()=>voiceOptions}});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(() => new Promise(resolve=>{app.close(resolve);app.closeAllConnections();}));
  const base = 'http://127.0.0.1:'+app.address().port;
  const post = (body, path='/api/call/turn', headers=auth) => fetch(base+path,{
    method:'POST', headers:{...headers,'content-type':'application/json'}, body:JSON.stringify(body)
  });
  const sock = (origin=PAGES_ORIGIN,path='/api/call/socket') => {
    const w = new WebSocket(base.replace('http:','ws:')+path,{origin});
    w.on('error',()=>{});
    t.after(()=>w.terminate());
    return w;
  };
  return {base,post,sock};
}
test('pairing environment is fail-closed, isolated from the local database', () => {
  for (const value of ['', 'short', 'x'.repeat(42)+'?']) assert.throws(()=>config({CALL_TUNNEL_TOKEN:value}),/CALL_TUNNEL_TOKEN/);
  const c=config();
  assert.equal(c.host,'127.0.0.1');
  assert.equal(c.memoryPath,':memory:');
  assert.deepEqual([...c.origins],[PAGES_ORIGIN]);
  assert.equal(config({CALL_TUNNEL_TOKEN:undefined,MEMORY_DB:'local.db'}).memoryPath,'local.db');
});

test('paired HTTP routes require bearer, exact origin and exact preflight', async t => {
  const {base,post}=await start(t);
  const health='/api/call/health';
  assert.equal((await fetch(base+health,{headers:{origin:PAGES_ORIGIN}})).status,401);
  assert.equal((await fetch(base+health,{headers:{...auth,origin:'https://evil.example'}})).status,403);
  const ready=await fetch(base+health,{headers:auth});
  assert.equal(ready.headers.get('access-control-allow-origin'),PAGES_ORIGIN);
  assert.deepEqual(await ready.json(),{ok:true,transport:'websocket',piperReady:false});
  assert.equal((await fetch(base+health,{headers:{authorization:auth.authorization}})).status,200);
  assert.equal((await fetch(base+health+'?token='+token,{headers:{origin:PAGES_ORIGIN}})).status,404);
  for (const path of ['/api/health','/api/memory','/api/memory/1','/api/chat','/api/call/socket','/api/call/..%2fchat']) {
    assert.equal((await fetch(base+path,{headers:auth})).status,404);
  }
  const headers={origin:PAGES_ORIGIN,'access-control-request-method':'POST',
    'access-control-request-headers':'authorization,content-type'};
  const pre=await fetch(base+'/api/call/turn',{method:'OPTIONS',headers});
  assert.equal(pre.status,204);
  assert.equal(pre.headers.get('access-control-allow-headers'),'Authorization, Content-Type');
  assert.equal(pre.headers.get('access-control-allow-credentials'),null);
  for (const wrong of [
    {...headers,origin:'https://evil.example'},
    {...headers,'access-control-request-headers':'authorization,x-memory-key'},
    {...headers,'access-control-request-method':'DELETE'}
  ]) assert.equal((await fetch(base+'/api/call/turn',{method:'OPTIONS',headers:wrong})).status,403);
  const response=await post(turn);
  assert.match(response.headers.get('content-type'),/^application\/x-ndjson/);
  assert.match(response.headers.get('cache-control'),/no-transform/);
  assert.equal(response.headers.get('access-control-allow-origin'),PAGES_ORIGIN);
  assert.match(await response.text(),/"type":"done"/);
  assert.deepEqual(await (await post({callId:turn.callId},'/api/call/end',{...auth,'x-memory-key':'a'.repeat(64)})).json(),{remembered:0});
});

test('WS validates Origin before upgrade and requires first-frame bearer', async t => {
  const {sock}=await start(t);
  for (const [origin, path, status] of [
    ['https://evil.example','/api/call/socket',403],
    [PAGES_ORIGIN,'/api/call/socket?token='+token,404]
  ]) {
    const w=sock(origin,path);
    const [,response]=await once(w,'unexpected-response');
    assert.equal(response.statusCode,status);
    response.resume();
  }
  for (const body of [null, JSON.stringify({token:token.toLowerCase(),turn}), JSON.stringify({token,turn:[],headers:{}})]) {
    const w=sock();
    await once(w,'open');
    const end=once(w,'close');
    if(body!==null)w.send(body);
    const [code]=await end;
    assert.equal(code,1008);
  }
});

test('WS emits start and sentence while voice is still being synthesized', {timeout:8000}, async t => {
  let release;
  let started;
  const synthStarted=new Promise(resolve=>{started=resolve;});
  const hold=new Promise(resolve=>{release=resolve;});
  t.after(release);
  const {sock}=await start(t,{voice:{synthesize:async()=>{started(); return hold;}}});
  const w=sock();
  const frames=[];
  let sentence;
  const gotSentence=new Promise(resolve=>{sentence=resolve;});
  w.on('message', data=>{
    const f=JSON.parse(data);
    frames.push(f);
    if(f.type==='sentence')sentence();
  });
  const end=once(w,'close');
  await once(w,'open');
  w.send(JSON.stringify({token,turn}));
  await Promise.all([synthStarted,gotSentence]);
  assert.equal(frames[0].type,'start');
  assert.equal(frames[1].type,'sentence');
  assert.equal(frames.some(x=>x.type==='audio'),false);
  release(voiceOptions);
  assert.equal((await end)[0],1000);
  assert.ok(frames.some(x=>x.type==='audio'));
  assert.equal(frames.at(-1).type,'done');
});

test('disconnecting the browser cancels upstream voice work', {timeout:8000}, async t => {
  let started;
  let cancelled;
  const begin=new Promise(resolve=>{started=resolve;});
  const abort=new Promise(resolve=>{cancelled=resolve;});
  const {sock}=await start(t,{voice:{synthesize:async({signal})=>{
    started();
    return new Promise(resolve=>signal.addEventListener('abort',()=>{cancelled();resolve(voiceOptions);},{once:true}));
  }}});
  const w=sock();
  await once(w,'open');
  w.send(JSON.stringify({token,turn}));
  await begin;
  const end=once(w,'close');
  w.close(1000);
  assert.equal((await end)[0],1000);
  await abort;
});
