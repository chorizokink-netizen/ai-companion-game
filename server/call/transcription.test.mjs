import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { access,writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createApp,configFromEnv } from '../index.mjs';
import { createCallTranscriber,normalizedWav } from './transcription.mjs';
import {callSttPrompt,commonCallWords} from './stt-hints.mjs';

function wav(size=6400) {
  const b=Buffer.alloc(44+size);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);
  b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(size,40);
  return b;
}

test('accepts 16 kHz PCM16 mono and only forwards canonical WAV',()=>{
  const sound=wav();
  assert.deepEqual(normalizedWav(sound),sound);
  const stereo=Buffer.from(sound);stereo.writeUInt16LE(2,22);
  const wrongRate=Buffer.from(sound);wrongRate.writeUInt32LE(48000,24);
  for (const bad of [stereo,wrongRate,sound.subarray(0,200),wav(0),wav(6401)]) {
    assert.throws(()=>normalizedWav(bad),{status:400,code:'INVALID_AUDIO'});
  }
  assert.throws(()=>normalizedWav(wav(640002)),{status:413,code:'AUDIO_TOO_LARGE'});
  const misc=Buffer.alloc(12);misc.write('LIST');misc.writeUInt32LE(4,4);
  const padded=Buffer.concat([sound.subarray(0,36),misc,sound.subarray(36)]);
  padded.writeUInt32LE(padded.length-8,4);
  assert.deepEqual(normalizedWav(padded),sound);
});

test('warm whisper.cpp uses fixed loopback, Ukrainian and no redirects',async ()=>{
  for (const invalid of ['https://localhost:8080','http://192.168.1.1:8080','http://localhost:8080/load']) {
    assert.throws(()=>createCallTranscriber({env:{CALL_WHISPER_URL:invalid}}),/loopback/);
  }
  assert.equal(createCallTranscriber({env:{}}),null);
  const transcribe=createCallTranscriber({env:{CALL_WHISPER_URL:'http://127.0.0.1:8080'},fetchImpl:async(url,request)=>{
    assert.equal(String(url),'http://127.0.0.1:8080/inference');
    assert.equal(request.redirect,'error');
    assert.equal(request.body.get('language'),'uk');
    assert.equal(request.body.get('no_context'),'true');
    assert.equal(request.body.get('prompt'),callSttPrompt([{kind:'call_pet',text:'Мурка'}]));
    assert.equal(request.body.get('response_format'),'json');
    assert.equal(request.body.get('beam_size'),'1');
    assert.equal(request.body.get('best_of'),'1');
    assert.deepEqual(Buffer.from(await request.body.get('file').arrayBuffer()),wav());
    return Response.json({text:'  Привіт, Міро! '});
  }});
  assert.equal(await transcribe(wav(),{facts:[{kind:'call_pet',text:'Мурка'}]}),'Привіт, Міро!');
});

test('CLI only invokes configured executable and removes WAV and transcript after success or failure',async ()=>{
  for(const fail of [false,true]) {
    let dir;
    const transcribe=createCallTranscriber({env:{CALL_WHISPER_EXECUTABLE:'whisper-cli',CALL_WHISPER_MODEL:'whisper-uk.bin'},
      execImpl:async(executable,args,options)=>{
        assert.equal(executable,'whisper-cli');
        assert.equal(args[args.indexOf('-l')+1],'uk');
        assert.equal(args[args.indexOf('-m')+1],'whisper-uk.bin');
        assert.equal(args[args.indexOf('--prompt')+1],callSttPrompt());
        assert.ok(!args.some(a=>a.includes('Мурка')));
        const input=args[args.indexOf('-f')+1];
        dir=dirname(input);
        assert.equal(options.cwd,dir);
        await access(input);
        if(fail)throw new Error('test failure');
        await writeFile(args[args.indexOf('-of')+1]+'.txt','Доброго вечора!\n');
      }});
    const capture=()=>transcribe(wav(),{facts:[{kind:'call_pet',text:'Мурка'}]});
    if(fail)await assert.rejects(capture(),/test failure/);
    else assert.equal(await capture(),'Доброго вечора!');
    await assert.rejects(access(dir),{code:'ENOENT'});
  }
});

test('HTTP transcription keeps origin and bearer gates, validates audio, bounds concurrency',async t=>{
  const token='a'.repeat(64), origin='https://example.test';
  const config=configFromEnv({PROVIDER:'demo',CALL_PROVIDER:'demo',MEMORY_DB:':memory:',ACCESS_TOKEN:token,ALLOWED_ORIGINS:origin,MAX_REQUESTS_PER_MINUTE:'8'});
  let heard=0, release, begin;
  const started=new Promise(resolve=>{begin=resolve;});
  const transcribe=async bytes=>{
    heard++;assert.deepEqual(bytes,wav());begin();
    await new Promise(resolve=>{release=resolve;});
    return 'Де Марко?';
  };
  const server=createApp(config,fetch,{voice:{},transcribe});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const endpoint='http://127.0.0.1:'+server.address().port+'/api/call/transcribe';
  const headers={authorization:'Bearer '+token,origin,'content-type':'audio/wav'};
  const send=(data=wav(),head=headers)=>fetch(endpoint,{method:'POST',headers:head,body:data});
  const health=new URL('/api/health',endpoint);
  assert.equal((await fetch(health)).status,401);
  assert.equal((await (await fetch(health,{headers})).json()).speechFallback,true);
  assert.equal((await send(wav(),{...headers,origin:'https://other.test'})).status,403);
  assert.equal((await send(wav(),{...headers,authorization:''})).status,401);
  assert.equal((await send(wav(),{...headers,'content-type':'application/json'})).status,415);
  assert.equal((await send(Buffer.from('not a WAV'))).status,400);
  assert.equal((await send(Buffer.alloc(650_000))).status,413);
  const inFlight=send();await started;
  assert.equal((await send()).status,429);
  release();
  const response=await inFlight;
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'),origin);
  assert.deepEqual(await response.json(),{transcript:'Де Марко?'});
  assert.equal(heard,1);
});


test('spelling prompt bounds hints and omits sensitive, raw or unrelated facts',()=>{
 assert.equal(commonCallWords.length,50);
 assert.equal(new Set(commonCallWords).size,50);
 const prompt=callSttPrompt([
  {kind:'name',text:'Соломія',original:'повний транскрипт з приватною фразою'},
  {kind:'call_pet',text:'Мурка'},
  {kind:'call_dessert',text:'лимонний пиріг'},
  {kind:'city',text:'Ужгород'},
  {kind:'call_concern',text:'моє занепокоєння'},
  {kind:'interest',text:'мій пароль котик'},
  {kind:'interest',text:'книжки https://example.test'},
  {kind:'birthday',text:'вісім квітня'},
 ]);
 assert.match(prompt,/Соломія.*Мурка.*Ужгород.*лимонний пиріг/u);
 assert.doesNotMatch(prompt,/пароль|https|приватною|занепокоєння|вісім квітня/u);
});
test('disabled hints explicitly clear the multipart prompt',async()=>{
 const decoder=createCallTranscriber({env:{CALL_WHISPER_URL:'http://127.0.0.1:8080',CALL_WHISPER_HINTS:'0'},
  fetchImpl:async(_url,{body})=>{
   assert.equal(body.get('prompt'),'');
   return Response.json({text:'Добрий день.'});
  }});
 assert.equal(await decoder(wav(),{facts:[{kind:'name',text:'Соломія'}]}),'Добрий день.');
});
test('audio opts in with the same owner as call turns; no key, another owner and deletion do not leak hints',async t=>{
 const keys=['b'.repeat(64),'c'.repeat(64)];
 const bearer='a'.repeat(64);
 const config=configFromEnv({PROVIDER:'demo',CALL_PROVIDER:'demo',MEMORY_DB:':memory:',ACCESS_TOKEN:bearer,MAX_REQUESTS_PER_MINUTE:'15'});
 const heard=[];
 const server=createApp(config,fetch,{voice:{synthesize:async()=>({engine:'browser',visemes:[]})},
  transcribe:async(_wav,{facts})=>{heard.push(callSttPrompt(facts));return 'Привіт.';}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const root='http://127.0.0.1:'+server.address().port;
 const headers={authorization:'Bearer '+bearer};
 const opts=key=>key?{'x-memory-key':key}:{};
 const turn=await fetch(root+'/api/call/turn',{method:'POST',headers:{...headers,...opts(keys[0]),'content-type':'application/json'},
  body:JSON.stringify({message:'Мою кішку звати Мурка.',language:'uk',adultConfirmed:true})});
 assert.equal(turn.status,200);await turn.text();
 const send=async key=>{
  const response=await fetch(root+'/api/call/transcribe',{method:'POST',headers:{...headers,...opts(key),'content-type':'audio/wav'},body:wav()});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{transcript:'Привіт.'});
 };
 await send(keys[0]);await send(keys[1]);await send(undefined);
 const del=await fetch(root+'/api/memory',{method:'DELETE',headers:{...headers,...opts(keys[0])}});
 assert.equal((await del.json()).deleted,1);
 await send(keys[0]);
 assert.match(heard[0],/Мурка/u);
 assert.deepEqual(heard.slice(1),[callSttPrompt(),callSttPrompt(),callSttPrompt()]);
});
