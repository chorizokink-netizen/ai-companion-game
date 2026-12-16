import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, configFromEnv } from '../index.mjs';

const stubAudio = {engine:'browser',audio:null,durationMs:null,timing:'none',visemes:[]};
const voice = {synthesize:async () => stubAudio};
const key='a'.repeat(64), other='b'.repeat(64);
const input = (message, extra) => ({message, language:'uk', adultConfirmed:true, ...extra});
const delta = (content, done=false) => JSON.stringify({message:{content},done})+'\n';

async function start(t,{env={},fetcher,tts=voice}={}) {
  const config=configFromEnv({PROVIDER:'demo',MEMORY_DB:':memory:',MAX_REQUESTS_PER_MINUTE:'120',...env});
  const app=createApp(config,fetcher,{voice:tts});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  const root='http://127.0.0.1:'+app.address().port;
  const close=()=>new Promise(resolve=>{ app.closeAllConnections(); app.close(resolve); });
  t.after(close);
  const post=(body,headers={},signal)=>fetch(root+'/api/call/turn',{
    method:'POST',signal,headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)
  });
  const memory=(owner,method='GET',suffix='')=>fetch(root+'/api/memory'+suffix,{method,headers:{'X-Memory-Key':owner}});
  return {post,memory,close};
}
async function* events(res) {
  assert.equal(res.status,200);
  assert.match(res.headers.get('content-type'),/^application\/x-ndjson/);
  const reader=res.body.getReader(), d=new TextDecoder();
  let buffer='';
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      buffer += d.decode(value,{stream:true});
      const lines=buffer.split('\n'); buffer=lines.pop();
      for(const line of lines) yield JSON.parse(line);
    }
    assert.equal(buffer,'');
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
}
const all=async res=>Array.fromAsync(events(await res));
const reply=frames=>frames.filter(x=>x.type==='sentence').map(x=>x.text).join(' ');
const finish=frames=>frames.at(-1);

test('keyless demo, ordered captions + browser speech, version and language',async t=>{
  const {post}=await start(t);
  const f=await all(post(input('Привіт!')));
  assert.deepEqual(f[0],{type:'start',version:1,language:'uk',crisis:false});
  assert.equal(finish(f).mode,'demo');
  const texts=f.filter(x=>x.type==='sentence');
  assert.match(reply(f),/[?]/u);
  assert.deepEqual(f.filter(x=>x.type==='audio').map(x=>x.seq),texts.map(x=>x.seq));
  assert.ok(f.filter(x=>x.type==='audio').every(x=>x.engine==='browser'));
});

test('first Ukrainian audio event arrives while Ollama is blocked on later text', {timeout:3000}, async t=>{
  let stream, first;
  const synth=[];
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async ()=>{
    return new Response(new ReadableStream({
      start(c){stream=c; c.enqueue(delta('Як добре, що ти тут.')); }
    }).pipeThrough(new TextEncoderStream()));
  },tts:{async synthesize(opts){synth.push(opts);return stubAudio;}}});
  const it=events(await post(input('Привіт!', {companion:{gender:'male'}})));
  for (;;) {
    const next=await it.next();
    assert.equal(next.done,false);
    if(next.value.type==='audio'){first=next.value;break;}
  }
  assert.equal(first.seq,0);
  assert.equal(synth[0].companion,'male');
  assert.match(synth[0].text,/Як добре/);
  stream.enqueue(delta('Хочеш поговорити?'));
  stream.enqueue(delta('',true));
  stream.close();
  const remaining=await Array.fromAsync(it);
  assert.deepEqual(finish(remaining),{type:'done',mode:'live',sentences:2});
});

test('pre- and post-caption provider failures have different outcomes',async t=>{
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async (_,req)=>{
    if (JSON.parse(req.body).messages.at(-1).content.includes('перше')) return new Response('unavailable',{status:503});
    return new Response(delta('Я слухаю. Ти можеш говорити.')+'garbage\n');
  }});
  assert.equal(finish(await all(post(input('перше')))).mode,'demo');
  const partial=await all(post(input('друге')));
  assert.equal(partial.some(x=>x.type==='audio'),true);
  assert.deepEqual(finish(partial),{type:'error',code:'CALL_INTERRUPTED'});
});

test('country selection is independent of speech language; crises skip model, cloud & memory',async t=>{
  const spoken=[];
  const {post,memory}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>assert.fail('provider called'),
    tts:{async synthesize(args){spoken.push(args);return stubAudio;}}});
  const headers={'X-Memory-Key':key};
  for (const [region,phones] of [['UA',['112','7333']],['PL',['112','116 123']],['GB',['999','116 123']],['other',[]]]) {
    const f=await all(post(input('Мене звати Ліна. Я випила забагато таблеток.',{adultConfirmed:false,crisisRegion:region}),headers));
    assert.equal(f[0].crisis,true);
    assert.deepEqual(f[0].resources.map(x=>x.number),phones);
    for(const n of phones) assert.ok(reply(f).includes(n));
  }
  assert.ok(spoken.length && spoken.every(x=>x.localOnly===true));
  assert.deepEqual(await (await memory(key)).json(),{facts:[]});
});

test('SQLite call memories are opt-in, survive restart, not shared across keys and deletable',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'brain-memory-'));
  t.after(async()=>rm(dir,{recursive:true,force:true}));
  const env={MEMORY_DB:join(dir,'call.db')};
  let server=await start(t,{env});
  await all(server.post(input('Мене звати Ліна. Завтра я складаю іспит. Мені сумно.'),{'X-Memory-Key':key}));
  await all(server.post(input('Я щаслива.'),{'X-Memory-Key':key}));
  await all(server.post(input('Мене звати Олена.')));
  await server.close();
  server=await start(t,{env});
  const {post,memory}=server;
  const frames=await all(post(input('Як мене звати?'),{'X-Memory-Key':key}));
  assert.match(reply(frames),/Ліна/u);
  assert.doesNotMatch(reply(await all(post(input('Як мене звати?'),{'X-Memory-Key':other}))),/Ліна/u);
  assert.match(reply(await all(post(input('Ти пам’ятаєш мій настрій?'),{'X-Memory-Key':key}))),/радісно/u);
  assert.match(reply(await all(post(input('Пам’ятаєш мій іспит?'),{'X-Memory-Key':key}))),/складаю іспит/u);
  const {facts}=await (await memory(key)).json();
  assert.equal(facts.length,3);
  assert.deepEqual(facts.map(f=>f.kind).sort(),['event','mood','name']);
  const id=facts.find(x=>x.kind==='mood').id;
  assert.equal((await (await memory(key,'DELETE','/'+id)).json()).deleted,true);
  assert.equal((await (await memory(key,'DELETE')).json()).deleted,2);
  assert.deepEqual((await (await memory(key)).json()).facts,[]);
});

test('age, coercion and cloud credentials are gated before generation',async t=>{
  assert.throws(()=>configFromEnv({CALL_PROVIDER:'openai',OPENAI_API_KEY:'value'}),/ACCESS_TOKEN/);
  assert.throws(()=>configFromEnv({CALL_TTS:'cloud',CALL_CLOUD_TTS_API_KEY:'value'}),/ACCESS_TOKEN/);
  assert.doesNotThrow(()=>configFromEnv({PROVIDER:'openai'}));
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>assert.fail('provider called')});
  assert.equal((await post(input('Привіт!', {adultConfirmed:false}))).status,403);
  const minor=await all(post(input('Мені 13 років')));
  assert.equal(minor[0].blocked,'underage');
  const r=await all(post(input('Ти єдина людина, яка мене розуміє.')));
  assert.match(reply(r),/не заміню близьких/u);
  assert.equal((await post(input('Привіт!'),{Origin:'https://outside.test'})).status,403);
});

test('disconnecting a browser cancels model stream and TTS', {timeout:3000}, async t=>{
  const controller=new AbortController();
  const cancelled=Promise.withResolvers(), stopped=Promise.withResolvers();
  let ttsStarted;
  const started=Promise.withResolvers();
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async (_,opts)=>{
    opts.signal.addEventListener('abort',cancelled.resolve,{once:true});
    return new Response(new ReadableStream({start(c){c.enqueue(delta('Добре, що ти тут.'));}}).pipeThrough(new TextEncoderStream()));
  },tts:{async synthesize({signal}) {
    ttsStarted=true; started.resolve();
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    stopped.resolve();
    return stubAudio;
  }}});
  const res=await post(input('Привіт!'),{},controller.signal);
  await started.promise;
  controller.abort();
  await Promise.all([cancelled.promise,stopped.promise]);
  assert.ok(ttsStarted);
  await res.body.cancel().catch(()=>{});
});

test('slow first Ollama sentence cancels upstream and cleanly speaks a local fallback', {timeout:3000}, async t=>{
  let aborted=false;
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama',CALL_FIRST_SENTENCE_MS:'100'},fetcher:async (_,req)=>{
    const bytes=new TextEncoder().encode(delta('Незавершена'));
    return new Response(new ReadableStream({start(c){
      c.enqueue(bytes);
      req.signal.addEventListener('abort',()=>{aborted=true;c.error(req.signal.reason);},{once:true});
    }}));
  }});
  const f=await all(post(input('У мене поганий день.')));
  assert.equal(aborted,true);
  assert.match(reply(f),/важкий день/iu);
  assert.doesNotMatch(reply(f),/Незавершена/iu);
  assert.equal(finish(f).fallback,'latency');
  assert.equal(finish(f).mode,'demo');
});

test('never voices exact user echoes or recent repeated assistant sentences',async t=>{
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async ()=>{
    return new Response(delta('Я щойно повернувся додому. Схоже, це було непросто. Хочеш видихнути й трохи перепочити?')+delta('',true));
  }});
  const f=await all(post(input('Я щойно повернувся додому.',{history:[{role:'assistant',content:'Схоже, це було непросто.'}]})));
  assert.equal(reply(f),'Хочеш видихнути й трохи перепочити?');
});
