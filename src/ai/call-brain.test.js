import test from 'node:test';
import assert from 'node:assert/strict';
import { callEvents, finishCall, newCallId, runCallTurn, visemeAt } from './call-brain.js';

const config={url:'https://companion.example.com',token:'abc'};
const body={message:'Привіт!',adultConfirmed:true};
const start={type:'start',version:1,language:'uk',crisis:false};
const sent=(seq,text)=>({type:'sentence',seq,text});
const audio=(seq)=>({type:'audio',seq,engine:'browser',audio:null,timing:'none',visemes:[]});
const done=(sentences)=>({type:'done',mode:'demo',sentences});
const enc=new TextEncoder();
const encode=(...frames)=>enc.encode(frames.map(x=>JSON.stringify(x)+'\n').join(''));
const response=(body)=>new Response(body,{headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});

test('NDJSON parser preserves UTF-8 across chunks and memory requires opt-in',async ()=>{
  let options;
  const bytes=encode(start,sent(0,'Привіт'),audio(0),done(1));
  const result=await Array.fromAsync(callEvents(config,body,{fetchImpl:async (url,opts)=>{
    options=opts;
    assert.equal(url,'https://companion.example.com/api/call/turn');
    return response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close();}}));
  }}));
  assert.equal(result[1].text,'Привіт');
  assert.equal(options.headers.Authorization,'Bearer abc');
  assert.equal(options.headers['X-Memory-Key'],undefined);
  await Array.fromAsync(callEvents({...config,remember:true},body,{fetchImpl:async (_,opts)=>{
    assert.match(opts.headers['X-Memory-Key'],/^[0-9a-f]{64}$/);
    return response(encode(start,done(0)));
  }}));
});

test('first syllable starts before stream completion; later audio queues in order', {timeout:3000}, async ()=>{
  let upstream;
  const first=Promise.withResolvers(), played=[];
  const hang=Promise.withResolvers();
  const turn=runCallTurn(config,body,{fetchImpl:async()=>response(new ReadableStream({
    start(c){upstream=c;c.enqueue(encode(start,sent(0,'Привіт'),audio(0)))}
  })),speak:(value,language,hooks)=>{
    assert.equal(language,'uk');
    played.push(value);
    hooks.onStart();
    if(played.length===1){first.resolve();hang.promise.then(hooks.onEnd);}
    else hooks.onEnd();
    return true;
  }});
  await first.promise;
  assert.deepEqual(played,['Привіт']);
  upstream.enqueue(encode(sent(1,'Як справи?'),audio(1),done(2)));
  upstream.close();
  assert.deepEqual(played,['Привіт']);
  hang.resolve();
  assert.deepEqual(await turn,done(2));
  assert.deepEqual(played,['Привіт','Як справи?']);
});

test('hang-up stops the current utterance and prevents queued audio', {timeout:3000}, async ()=>{
  const control=new AbortController(), first=Promise.withResolvers(), played=[];
  let stops=0;
  const turn=runCallTurn(config,body,{signal:control.signal,
    fetchImpl:async()=>response(encode(start,sent(0,'A'),sent(1,'B'),audio(0),audio(1),done(2))),
    speak:(text)=>{played.push(text);first.resolve();return true;},stop:()=>stops++
  });
  const result=assert.rejects(turn,{name:'AbortError'});
  await first.promise;
  control.abort();
  await result;
  assert.deepEqual(played,['A']);
  assert.equal(stops,1);
});

test('incomplete or misordered streams cannot look like success',async ()=>{
  await assert.rejects(Array.fromAsync(callEvents(config,body,{fetchImpl:async()=>response(encode(start,sent(0,'A')))})),/interrupted/);
  await assert.rejects(runCallTurn(config,body,{fetchImpl:async()=>response(encode(start,audio(0),done(1)))}),/order/);
});
test('viseme selection uses elapsed audio time and the neutral endpoint',()=>{
  const cues=[{atMs:0,id:'SIL'},{atMs:35,id:'MBP'},{atMs:100,id:'A'},{atMs:280,id:'SIL'}];
  assert.deepEqual([0,60,101,300].map(t=>visemeAt(cues,t)),['SIL','MBP','A','SIL']);
});


test('hang-up persists only opted-in calls through a separate authenticated request',async()=>{
  const id=newCallId();
  assert.match(id,/^[a-f0-9]{32}$/);
  assert.notEqual(newCallId(),id);
  assert.deepEqual(await finishCall(config,id,{fetchImpl:async()=>assert.fail('memory off')}),{remembered:0});
  assert.deepEqual(await finishCall({...config,remember:true},id,{fetchImpl:async(url,opts)=>{
    assert.equal(url,'https://companion.example.com/api/call/end');
    assert.equal(opts.headers.Authorization,'Bearer abc');
    assert.match(opts.headers['X-Memory-Key'],/^[0-9a-f]{64}$/);
    assert.deepEqual(JSON.parse(opts.body),{callId:id});
    assert.ok(opts.keepalive);
    return Response.json({remembered:2});
  }}),{remembered:2});
});

test('filler playback is independent of sequence and never repeats the last clip', async ()=>{
  const heard=[];
  const fill={type:'filler',engine:'piper',id:0,text:'Хм…',audio:{mimeType:'audio/wav',base64:'AAAA'}};
  const result=await runCallTurn(config,{...body,filler:true,lastFiller:0},{
    fetchImpl:async()=>response(encode(start,fill,sent(0,'А ось відповідь.'),audio(0),done(1))),
    speak:(text,_lang,hooks)=>{heard.push(text);hooks.onStart();hooks.onEnd();return true;},
  });
  assert.deepEqual(heard,['А ось відповідь.']);
  assert.deepEqual(result,done(1));
});

test('the first answer preempts a playing filler without aborting the turn', {timeout:3000}, async ()=>{
  let upstream, stops=0;
  const heard=[], started=Promise.withResolvers();
  const fill={type:'filler',engine:'piper',id:0,text:'Хм…',audio:{mimeType:'audio/wav',base64:'AAAA'}};
  const turn=runCallTurn(config,{...body,filler:true},{
    fetchImpl:async()=>response(new ReadableStream({start(c){upstream=c;c.enqueue(encode(start,fill))}})),
    stop:()=>stops++,
    speak:(text,_lang,hooks)=>{heard.push(text);hooks.onStart();if(text===fill.text)started.resolve(hooks);else hooks.onEnd();return true;},
  });
  const fillerAudio=await started.promise;
  upstream.enqueue(encode(sent(0,'А ось відповідь.'),audio(0),done(1)));upstream.close();
  assert.deepEqual(await turn,done(1));
  assert.deepEqual(heard,['Хм…','А ось відповідь.']);
  assert.equal(stops,1);
  assert(fillerAudio.signal.aborted);
});
