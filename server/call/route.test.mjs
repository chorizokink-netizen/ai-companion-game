import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { callLifeLines } from '../../shared/fixtures/call-life.mjs';
import { createApp, configFromEnv } from '../index.mjs';

const stubAudio = {engine:'browser',audio:null,durationMs:null,timing:'none',visemes:[]};
const voice = {synthesize:async () => stubAudio};
const key='a'.repeat(64), other='b'.repeat(64);
const input = (message, extra) => ({message, language:'uk', adultConfirmed:true, ...extra});
const delta = (content, done=false) => JSON.stringify({message:{content},done})+'\n';

async function start(t,{env={},fetcher,tts=voice}={}) {
  const config=configFromEnv({PROVIDER:'demo',CALL_PROVIDER:'demo',MEMORY_DB:':memory:',MAX_REQUESTS_PER_MINUTE:'120',...env});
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
  const end=(callId,owner)=>fetch(root+'/api/call/end',{method:'POST',
    headers:{'Content-Type':'application/json',...(owner ? {'X-Memory-Key':owner} : {})},body:JSON.stringify({callId})});
  return {post,memory,end,close,root};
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
  let server;
  t.after(async()=>{
    await server?.close();
    await rm(dir,{recursive:true,force:true});
  });
  const env={MEMORY_DB:join(dir,'call.db')};
  server=await start(t,{env});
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

const token='9'.repeat(64), auth={Authorization:'Bearer '+token};
const streamCloud = (...frames) => new Response(frames.map(f=>'data: '+(typeof f==='string'?f:JSON.stringify(f))+'\n\n').join(''));

test('cloud uses configured order and model-specific overrides; next provider only before first sentence',async t=>{
  const reached=[];
  const {post}=await start(t,{env:{CALL_PROVIDER:'auto',ACCESS_TOKEN:token,CALL_CLOUD_ORDER:'gemini,openai,claude',
    GEMINI_API_KEY:'gem',OPENAI_API_KEY:'open',ANTHROPIC_API_KEY:'ant',CALL_OPENAI_MODEL:'test-mini'},fetcher:async (url,req)=>{
    const hostname = new URL(url).hostname;
    reached.push(hostname);
    if (hostname==='generativelanguage.googleapis.com') return new Response('',{status:429});
    assert.equal(JSON.parse(req.body).model,'test-mini');
    assert.equal(req.headers.authorization,'Bearer open');
    return streamCloud({choices:[{delta:{content:'Добре, що ти подзвонив.'}}]},'[DONE]');
  }});
  const f=await all(post(input('Привіт!'),auth));
  assert.equal(reply(f),'Добре, що ти подзвонив.');
  assert.deepEqual(reached,['generativelanguage.googleapis.com','api.openai.com']);
});

test('slow cloud first sentence aborts, and Ollama can still generate its own full reply',{timeout:3000},async t=>{
  let aborted=false;
  const {post}=await start(t,{env:{CALL_PROVIDER:'auto',ACCESS_TOKEN:token,CALL_CLOUD_FIRST_SENTENCE_MS:'100',OPENAI_API_KEY:'key'},
    fetcher:async (url,req)=>{
      if (new URL(url).hostname==='127.0.0.1') {
        assert.equal(aborted,true);
        assert.equal(req.headers.authorization,undefined);
        return new Response(delta('Я слухаю, розповідай.')+delta('',true));
      }
      return new Response(new ReadableStream({start(c){
        c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'Незавершений початок'}}]})+'\n\n'));
        req.signal.addEventListener('abort',()=>{aborted=true;c.error(req.signal.reason);},{once:true});
      }}));
    }});
  const f=await all(post(input('Привіт!'),auth));
  assert.equal(reply(f),'Я слухаю, розповідай.');
  assert.equal(finish(f).mode,'live');
});

test('call ID stores opt-in facts during the call, preserves it across restart, recalls once and supports deletion',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'brain-summary-'));
  let server;
  t.after(async()=>{
    await server?.close();
    await rm(dir,{recursive:true,force:true});
  });
  const env={MEMORY_DB:join(dir,'call.db')};
  server=await start(t,{env});
  const callId='a'.repeat(32), next='b'.repeat(32), headers={'X-Memory-Key':key};
  await all(server.post(input('Мене звати Ліна. Мені тривожно. У мене завтра співбесіда.',{callId}),headers));
  await all(server.post(input('Планую піти в кіно.',{callId}),headers));
  await all(server.post(input('Мене звати Марко.',{callId})));
  assert.equal((await (await server.memory(key)).json()).facts.length,5);
  assert.equal((await server.end(callId)).status,401);
  assert.deepEqual(await (await server.end(callId,other)).json(),{remembered:0});
  assert.deepEqual(await (await server.end(callId,key)).json(),{remembered:5});
  assert.deepEqual(await (await server.end(callId,key)).json(),{remembered:0});
  await server.close();
  server=await start(t,{env});
  const {facts}=await (await server.memory(key)).json();
  assert.deepEqual(facts.map(f=>f.kind).sort(),['call_interview','event','mood','name','plan']);
  const cue=reply(await all(server.post(input('Привіт!',{callId:next}),headers)));
  assert.match(cue,/співбесіда/u);
  assert.doesNotMatch(reply(await all(server.post(input('Привіт!',{callId:next}),headers))),/співбесіда/u);
  await all(server.post(input('Мене звати Олена.',{callId:next}),headers));
  await server.memory(key,'DELETE');
  assert.deepEqual(await (await server.end(next,key)).json(),{remembered:0});
  assert.deepEqual(await (await server.memory(key)).json(),{facts:[]});
});

test('prepared Ukrainian lines do not repeat adjacent failed turns',async t=>{
  const {post}=await start(t);
  const a=reply(await all(post(input('Мені самотньо.'))));
  const b=reply(await all(post(input('Мені самотньо.',{history:[{role:'assistant',content:a}]}))));
  assert.notEqual(a,b);
});


test('does not voice model claims of an invented shared past',async t=>{
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>new Response(
    delta('Ти пам’ятаєш, як ми завжди мріяли про море? Можеш написати другові «Привіт»!')+delta('',true)
  )});
  const f=await all(post(input('Хочу написати старому другові.')));
  assert.equal(reply(f),'Можеш написати другові «Привіт»!');
});

test('a late turn sends a cached Piper filler without counting it as an answer', {timeout:3000}, async t=>{
  let stream;
  const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>new Response(new ReadableStream({
    start(c){stream=c}
  }).pipeThrough(new TextEncoderStream())),tts:{
    synthesize:async()=>stubAudio,
    filler(gender, previous){assert.equal(gender,'male');assert.equal(previous,0);
      return {id:1,text:'Зараз подумаю.',engine:'piper',audio:{base64:'xx'}};
    },
  }});
  const it=events(await post(input('Розкажи щось цікаве.',{filler:true,lastFiller:0,elapsedSinceSpeechMs:1190,companion:{gender:'male'}})));
  assert.equal((await it.next()).value.type,'start');
  const fill=(await it.next()).value;
  assert.equal(fill.type,'filler');
  assert.equal(fill.id,1);
  stream.enqueue(delta('Цікаві історії часто починаються з дрібниць.',true));
  stream.close();
  const remaining=await Array.fromAsync(it);
  assert.equal(finish(remaining).sentences,1);
  assert.equal(reply(remaining),'Цікаві історії часто починаються з дрібниць.');
});

test('call entry warm-up is authenticated and deduplicates Ollama loading', async t=>{
  let modelLoads=0;
  let piperLoads=0;
  const {root}=await start(t,{env:{CALL_PROVIDER:'ollama',ACCESS_TOKEN:key},tts:{
    warmup(){piperLoads++;},synthesize:async()=>stubAudio,
  },fetcher:async(url, init)=>{
    modelLoads++;
    const req=JSON.parse(init.body);
    assert.equal(new URL(url).hostname,'127.0.0.1');
    assert.equal(req.stream,false);
    assert.deepEqual(req.messages,[]);
    return Response.json({done:true});
  }});
  const unauth=await fetch(root+'/api/call/warm',{method:'POST'});
  assert.equal(unauth.status,401);await unauth.json();
  assert.equal(modelLoads,0);
  for(let i=0;i<2;i++){
    const response=await fetch(root+'/api/call/warm',{method:'POST',headers:{Authorization:'Bearer '+key}});
    assert.equal(response.status,202);await response.json();
  }
  assert.equal(modelLoads,1);
  assert.ok(piperLoads>=1);
});

test('call-life: ten HTTP replies carry bounded expression metadata, and recall a generic plan',async t=>{
  const {post,end}=await start(t);
  const callId='c'.repeat(32),headers={'X-Memory-Key':key};
  for(const [text,mood,gesture] of callLifeLines){
    const frames=(await all(post(input(text,{callId}),headers))).filter(e=>e.type==='sentence');
    assert.ok(frames.length,text);
    if(mood)assert.equal(frames[0].mood,mood,text);
    if(gesture!==undefined)assert.equal(frames[0].gesture??null,gesture,text);
    assert.ok(frames.every(e=>e.mood===frames[0].mood));
    assert.ok(frames.slice(1).every(e=>e.gesture===undefined));
  }
  await all(post(input('Планую намалювати море.',{callId:'e'.repeat(32)}),headers));
  await end('e'.repeat(32),key);
  const greeting=owner=>all(post(input('Привіт!',{callId:'d'.repeat(32),opening:true}),{'X-Memory-Key':owner}));
  assert.match(reply(await greeting(key)),/намалювати море/u);
  assert.doesNotMatch(reply(await greeting(other)),/намалювати море/u);
});

test('a topic-specific Piper sentence arrives before the provider, which still streams the continuation', {timeout:3000}, async t=>{
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>{
   await gate;
   return new Response(delta('Що ти хочеш намалювати?',true));
 },tts:{async synthesize(){return {...stubAudio,engine:'piper'}}}});
 try{
  const it=events(await post(input('Хочу спробувати малювати аквареллю.',{contextualLead:true})));
  const start=(await it.next()).value;
  const first=(await it.next()).value;
  const audio=(await it.next()).value;
  assert.equal(start.type,'start');
  assert.equal(first.contextualLead,true);
  assert.match(first.text,/творче/u);
  const words=first.text.match(/[\p{L}]+/gu).length;
  assert.ok(words>=5&&words<=8);
  assert.equal(audio.contextualLead,true);
  assert.equal(audio.engine,'piper');
  release();
  const continuation=await Array.fromAsync(it);
  assert.match(reply(continuation),/намалювати/u);
  assert.equal(finish(continuation).mode,'live');
 }finally{release()}
});

test('direct recall uses opt-in facts from an earlier call, not another owner',async t=>{
 const {post}=await start(t);
 const headers={'X-Memory-Key':key};
 await all(post(input('Мій улюблений десерт — лимонний пиріг.',{callId:'c'.repeat(32)}),headers));
 const ask=input('Нагадай, який мій улюблений десерт?',{callId:'d'.repeat(32)});
 const found=await all(post(ask,headers));
 assert.equal(finish(found).mode,'local');
 assert.match(reply(found),/лимонний пиріг/u);
 assert.doesNotMatch(reply(await all(post(ask,{'X-Memory-Key':other}))),/лимонний пиріг/u);
});

test('an unfamiliar plan is in model context after the original message ages out',async t=>{
 const seen=[];
 const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async(_url, init)=>{
   seen.push(JSON.parse(init.body).messages);
   return new Response(delta('Розкажи мені трохи більше про це.',true));
 }});
 const callId='e'.repeat(32),headers={'X-Memory-Key':key};
 const fact='Завтра я піду на репетицію хору.';
 const history=[{role:'user',content:fact},{role:'assistant',content:'Маркер давньої відповіді.'}];
 await all(post(input(fact,{callId}),headers));
 for(let i=0;i<5;i++){
   const line='Міркую про різні речі, номер '+i+'.';
   await all(post(input(line,{callId,history}),headers));
   history.push({role:'user',content:line},{role:'assistant',content:'Я уважно тебе слухаю.'});
 }
 await all(post(input('Що я планую на завтра?',{callId,history}),headers));
 const last=seen.at(-1);
 assert.ok(last.some(x=>x.role==='system'&&/репетицію хору/u.test(x.content)));
 assert.ok(last.every(x=>x.content!=='Маркер давньої відповіді.'));
 assert.equal(last.filter(x=>x.role!=='system').length,9);
});

test('fact extraction waits for response completion and a delete cancels the queued write', {timeout:3000}, async t=>{
 let release, arrived;
 let gate, entered;
 const pause=()=>{gate=new Promise(r=>{release=r});entered=new Promise(r=>{arrived=r})};
 pause();
 const {post,memory}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>{
   const wait=gate;arrived();
   await wait;
   return new Response(delta('Розкажи мені трохи більше про це.',true));
 }});
 const headers={'X-Memory-Key':key};
 try{
   const first=all(post(input('Мою кішку звати Луна.',{callId:'a'.repeat(32)}),headers));
   await entered;
   assert.deepEqual((await (await memory(key)).json()).facts,[]);
   release();
   await first;
   const facts=(await (await memory(key)).json()).facts;
   assert.ok(facts.some(f=>f.kind==='call_pet'&&f.text==='Луна'));
   pause();
   const second=all(post(input('Мою кішку звати Мура.',{callId:'b'.repeat(32)}),headers));
   await entered;
   assert.equal((await (await memory(key,'DELETE')).json()).deleted,1);
   release();
   await second;
   assert.deepEqual((await (await memory(key)).json()).facts,[]);
 }finally{release()}
});

test('voice turns and text chat look up the same opt-in owner, not the call ID',async t=>{
 const {root,post}=await start(t);
 const headers={'X-Memory-Key':key};
 const chat=(message,owner=key)=>fetch(root+'/api/chat',{
   method:'POST',headers:{'Content-Type':'application/json','X-Memory-Key':owner},body:JSON.stringify(input(message))
 }).then(r=>r.json());
 await chat('Мене звати Олена.');
 let turn=await all(post(input('Як мене звати?',{callId:'a'.repeat(32)}),headers));
 assert.match(reply(turn),/Олена/iu);
 await all(post(input('Мене звати Марко.',{callId:'a'.repeat(32)}),headers));
 assert.match((await chat('Як мене звати?')).reply,/Марко/iu);
 turn=await all(post(input('Як мене звати?',{callId:'b'.repeat(32)}),headers));
 assert.match(reply(turn),/Марко/iu);
 assert.doesNotMatch((await chat('Як мене звати?',other)).reply,/Марко/iu);
});

test('unrecognized recall value prompts clarification without sending it to the model',async t=>{
 let upstream=0;
 const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>{upstream++;throw Error('unexpected upstream')}});
 const f=await all(post(input('І понятаєш як звати мою кишку, звати мою чишку?',{callId:'e'.repeat(32)}),{'X-Memory-Key':key}));
 assert.equal(upstream,0);
 assert.equal(finish(f).mode,'local');
 assert.match(reply(f),/Не пам’ятаю імені/u);
});

test('adds a verified memory detail when the local model replies with a generic question',async t=>{
 const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>new Response(JSON.stringify({message:{content:'Що саме тебе хвилює?'},done:true})+'\n')});
 const profile='c'.repeat(64);
 for await(const _ of events(await post(input('У мене післязавтра співбесіда.',{remember:true}),{'x-memory-key':profile}))) {}
 await new Promise(resolve=>setTimeout(resolve,30));
 const rows=[];
 for await(const e of events(await post(input('Хвилююсь перед співбесідою.',{remember:true}),{'x-memory-key':profile}))) rows.push(e);
 assert.ok(rows.some(x=>x.type==='sentence'&&/післязавтра/u.test(x.text)));
 assert.equal(rows.filter(x=>x.type==='sentence').length,2);
});

test('a browser-dialog detail survives eight intervening turns without leaking to another owner',async t=>{
 const {post,memory}=await start(t);
 const headers={'X-Memory-Key':key};
 const callId='c'.repeat(32);
 await all(post(input('Сьогодні я знайшов загублений гаманець.',{callId}),headers));
 const stored=(await (await memory(key)).json()).facts;
 assert.ok(stored.some(f=>f.kind==='event'&&/гаманець/u.test(f.text)));
 const history=Array.from({length:8},(_,i)=>({role:i%2?'assistant':'user',content:'Тепер поговорімо про погоду.'}));
 const query=input('Про що ми говорили?',{callId,history});
 assert.match(reply(await all(post(query,headers))),/загублений гаманець/u);
 assert.doesNotMatch(reply(await all(post(query,{'X-Memory-Key':other}))),/гаманець/u);
});

test('generated blunt microphone question is replaced before both caption and voice synthesis',async t=>{
 const spoken=[];
 const {post}=await start(t,{env:{CALL_PROVIDER:'ollama'},fetcher:async()=>new Response(delta('Ти говориш, чи ні?')+delta('',true)),tts:{async synthesize(opts){spoken.push(opts.text);return stubAudio;}}});
 const frames=await all(post(input('Алло!')));
 const expected='Мені тебе не чути, можеш сказати ще раз?';
 assert.equal(reply(frames),expected);
 assert.deepEqual(spoken,[expected]);
 assert.equal(finish(frames).mode,'live');
});
