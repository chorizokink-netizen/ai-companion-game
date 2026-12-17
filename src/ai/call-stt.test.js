import test from 'node:test';
import assert from 'node:assert/strict';
import {callPcmFrames,callVoiceGate,callWav,transcribeCallWav} from './call-stt.js';
import {createVoiceCall} from './voice-call.js';

test('voice detection triggers barge-in before upload, waits 30 quiet 20ms frames, then emits mono PCM16 WAV',()=>{
 const pumping=[], speech=new Float32Array(960).fill(.08), silence=new Float32Array(960);
 const gate=callVoiceGate({onStart:()=>pumping.push('start'),onEnd:frames=>pumping.push(callWav(frames,48000))});
 for(let i=0;i<12;i++)gate.push(i===4?new Float32Array(960).fill(.009):silence);
 gate.push(speech);assert.equal(pumping.length,0);
 gate.push(speech);assert.deepEqual(pumping,['start']);
 gate.push(speech);
 for(let i=0;i<29;i++)gate.push(silence);
 assert.deepEqual(pumping,['start']);
 gate.push(silence);
 const file=pumping[1],v=new DataView(file);
 assert.equal(v.getUint16(22,true),1);
 assert.equal(v.getUint32(24,true),16000);
 assert.equal(v.getUint16(34,true),16);
 assert.equal(v.getUint32(40,true),22*320*2);
 assert(v.getInt16(44+2*320*2,true)>200);
 assert(v.getInt16(44+10*320*2,true)>2000);
 gate.push(speech);gate.push(speech);
 for(let i=0;i<30;i++)gate.push(silence);
 assert.equal(pumping.length,3);
 assert.equal(pumping.at(-1),'start');
});

test('server fallback starts only on unmute, interrupts playback before transcription, cancels and drops stale text',async()=>{
 const events=[];
 let options,resolve,recordSignal;
 const call=createVoiceCall({
  host:{},canTranscribe:()=>true,onUtterance:t=>events.push(t),onInterrupt:()=>events.push('stop'),
  audio:{},openMic:async(_host,opts)=>{options=opts},
  transcribe:(_wave,{signal})=>{recordSignal=signal;return new Promise(done=>{resolve=done;});},
 });
 call.accept();
 assert.equal(options,undefined);
 assert(call.setMicrophone(true));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(call.getState().recognition,'server-listening');
 call.beginExternal('old reply');
 options.onStart();options.onAudio(new ArrayBuffer(100));
 assert.deepEqual(events,['stop']);
 await new Promise(resolve=>setImmediate(resolve));
 resolve('Привіт');
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events,['stop','Привіт']);
 options.onStart();options.onAudio(new ArrayBuffer(100));
 await new Promise(resolve=>setImmediate(resolve));
 call.end();assert(recordSignal.aborted);
 resolve('late');
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events,['stop','Привіт','stop']);
 assert(options.signal.aborted);
});

test('speech clips go only to the configured endpoint and never follow a redirect',async()=>{
 const wave=new ArrayBuffer(64);
 const text=await transcribeCallWav({url:'https://owner.example/prefix',token:'sample'},wave,{
  fetchImpl:async(url,request)=>{
   assert.equal(url,'https://owner.example/prefix/api/call/transcribe');
   assert.equal(request.body,wave);
   assert.equal(request.headers['Content-Type'],'audio/wav');
   assert.equal(request.headers.Authorization,'Bearer sample');
   assert.equal(request.headers['X-Memory-Key'],undefined);
   assert.equal(request.redirect,'error');
   assert.equal(request.credentials,'omit');
   return Response.json({transcript:' Привіт! '});
  },
 });
 assert.equal(text,'Привіт!');
});

test('fallback joins browser audio buffers into the same non-overlapping gate frames',()=>{
 const seen=[];const feed=callPcmFrames(4,array=>seen.push(array));
 const first=Float32Array.of(1,.5,-.5);
 feed(first);first.fill(0);
 feed(Float32Array.of(-1,.25,.5,.75,1,0));
 assert.deepEqual(seen.map(a=>[...a]),[[1,.5,-.5,-1],[.25,.5,.75,1]]);
 feed(Float32Array.of(0,0,1));
 assert.deepEqual([...seen[2]],[0,0,0,1]);
});
test('server memory opt-in shares the existing owner key, not browser-only memory',async()=>{
 const config={url:'https://owner.example',token:'sample',browserMemory:true};
 for(const remember of [false,true]){
  await transcribeCallWav({...config,remember},new ArrayBuffer(64),{
   fetchImpl:async(_url,{headers})=>{
    if(remember)assert.match(headers['X-Memory-Key'],/^[0-9a-f]{64}$/u);
    else assert.equal(headers['X-Memory-Key'],undefined);
    return Response.json({transcript:'Привіт.'});
   },
  });
 }
});
