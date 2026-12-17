import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {speakLine,startRecognition,stopSpeech} from './voice.js';

function setup(overrides={}){
  const events=new Map(),calls=[];
  const plugin={
    async addListener(name,fn){if(!events.has(name))events.set(name,new Set());events.get(name).add(fn);return {remove(){events.get(name).delete(fn)}}},
    async availability(){return {available:true,onDevice:true}},
    async start(opts){calls.push(['start',opts])},
    async stop(){calls.push(['stop'])},
    async cancel(){calls.push(['cancel'])},
    async speak(opts){calls.push(['speak',opts])},
    async stopSpeaking(){calls.push(['stopSpeaking'])},
    ...overrides
  };
  globalThis.window={Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{CompanionSpeech:plugin}}};
  return {calls,emit(name,data){for(const handler of [...events.get(name)??[]])handler(data)}};
}

test('native recognition subscribes before start, produces final text, and detaches listeners',async()=>{
  const {calls,emit}=setup();
  let started=0,ended=0;
  const texts=[];
  const recording=startRecognition('pl',{onStart:()=>started++,onText:text=>texts.push(text),onEnd:()=>ended++,onError:assert.fail});
  await flush();
  assert.deepEqual(calls,[['start',{lang:'pl-PL'}]]);
  assert.equal(started,1);
  await recording.stop();
  emit('result',{transcript:' dzień dobry '});
  emit('end',{});
  emit('result',{transcript:'ignored'});
  assert.deepEqual(texts,['dzień dobry']);
  assert.equal(ended,1);
});

test('permission denial and unavailable device recognizer cleanly end',async()=>{
  for(const [overrides,code] of [
    [{async start(){throw Object.assign(new Error(),{code:'not-allowed'})}},'not-allowed'],
    [{async availability(){return {available:false}}},'service-unavailable'],
  ]){
    const {emit}=setup(overrides);
    const results=[];
    startRecognition('uk',{onText:assert.fail,onError:err=>results.push(err),onEnd:()=>results.push('end')});
    await flush();
    emit('result',{transcript:'ignored'});
    assert.deepEqual(results,[code,'end']);
  }
});

test('native playback ignores unrelated utterance events',async()=>{
  const {calls,emit}=setup();
  const states=[];
  assert.equal(speakLine('Hello','en',{onStart:()=>states.push('start'),onEnd:()=>states.push('end')}),true);
  await flush();
  const [type,data]=calls[0];
  assert.equal(type,'speak');
  assert.equal(data.lang,'en-US');
  emit('speechEnd',{requestId:'old'});
  emit('speechStart',{requestId:data.requestId});
  emit('speechEnd',{requestId:data.requestId});
  assert.deepEqual(states,['start','end']);
  stopSpeech();
  await flush();
  assert.equal(calls.at(-1)[0],'stopSpeaking');
});

test('browser recognition starts synchronously on the user event stack',()=>{
  let started=false;
  globalThis.window={webkitSpeechRecognition:class {start(){started=true}}};
  const r=startRecognition('uk',{onText(){},onEnd(){},onError(){}});
  assert.ok(started);
  assert.equal(r.lang,'uk-UA');
});

test('WAV queue finishes once if Web Audio never emits ended',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let speaker,stops=0,ended=0;
  const prev=globalThis.window;
  t.after(()=>{stopSpeech();globalThis.window=prev});
  globalThis.window={AudioContext:class{
    state='running';currentTime=1;destination={};
    async decodeAudioData(){return {duration:3}}
    createAnalyser(){return {connect(){},disconnect(){}}}
    createBufferSource(){return speaker={connect(){},disconnect(){},start(){},stop(){stops++}}}
  }};
  let started;
  const ready=new Promise(resolve=>started=resolve);
  assert.equal(speakLine('Привіт','uk',{wave:new ArrayBuffer(16),onStart:started,onEnd:()=>ended++}),true);
  await ready;
  const lateEnded=speaker.onended;
  t.mock.timers.tick(4249);assert.equal(ended,0);
  t.mock.timers.tick(1);assert.equal(ended,1);
  assert.equal(stops,1);
  lateEnded();assert.equal(ended,1);
});

test('night wave attenuates audio and keeps visemes in source time',async t=>{
 const prev=globalThis.window;
 t.after(()=>{stopSpeech();globalThis.window=prev});
 let context,speaker,gain;
 globalThis.window={AudioContext:class{
   constructor(){context=this}
   state='running';currentTime=1;destination={};
   async decodeAudioData(){return {duration:3}}
   createAnalyser(){return {connect(){},disconnect(){}}}
   createGain(){return gain={gain:{value:1},connect(){},disconnect(){}}}
   createBufferSource(){return speaker={playbackRate:{value:1},connect(){},disconnect(){},start(){},stop(){}}}
 }};
 let ready;
 const clock=await new Promise(resolve=>{
   ready=speakLine('Не спиться?','uk',{wave:new ArrayBuffer(16),rateScale:.9,volume:.8,onAudioClock:resolve});
 });
 assert.equal(ready,true);
 assert.equal(speaker.playbackRate.value,.9);
 assert.equal(gain.gain.value,.8);
 context.currentTime=2;
 assert.equal(clock(),.9);
});

test('PCM inhale lead schedules sound and captions once and cancels cleanly',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const prev=globalThis.window;
  t.after(()=>{stopSpeech();globalThis.window=prev});
  const starts=[];const nodes=[];let captions=0,clock;
  globalThis.window={AudioContext:class{
    state='running';currentTime=1;destination={};
    async decodeAudioData(){return {duration:3}}
    createAnalyser(){return {connect(){},disconnect(){}}}
    createBufferSource(){
      const node={stopped:false,connect(){},disconnect(){},start(at){starts.push(at)},stop(){this.stopped=true}};
      nodes.push(node);return node;
    }
  }};
  const speak=()=>speakLine('Привіт','uk',{wave:new ArrayBuffer(16),prepareSpeech:()=>285,
    onStart:()=>captions++,onAudioClock:value=>{clock=value}});
  assert.equal(speak(),true);await Promise.resolve();
  assert.deepEqual(starts,[1.285]);
  t.mock.timers.tick(284);assert.equal(captions,0);
  stopSpeech();t.mock.timers.tick(1100);assert.equal(captions,0);assert(nodes[0].stopped);
  assert.equal(speak(),true);await Promise.resolve();
  t.mock.timers.tick(285);assert.equal(captions,1);assert.equal(clock(),0);
});

test('neural speech waits for the matching decoded clip and uses its bounded source offset',async t=>{
 const prev=globalThis.window;
 t.after(()=>{stopSpeech();globalThis.window=prev});
 let context,source,release,finished=0,aligned;
 const starts=[];
 globalThis.window={AudioContext:class{
   constructor(){context=this}
   state='running';currentTime=1;destination={};
   async decodeAudioData(){return {duration:3}}
   createAnalyser(){return {connect(){},disconnect(){}}}
   createBufferSource(){return source={playbackRate:{value:1},connect(){},disconnect(){},start(...args){starts.push(args)},stop(){}}}
 }};
 const wave=new ArrayBuffer(16);
 let selected;
 const clock=new Promise(resolve=>selected=resolve);
 const video=new Promise(resolve=>release=resolve);
 speakLine('Привіт','uk',{wave,rateScale:.9,
  prepareVisual(bytes,opts){assert.equal(bytes,wave);assert.equal(opts.rate,.9);return video},onAudioClock:selected});
 await flush();assert.deepEqual(starts,[]);
 release({elapsed:()=>.061,finish(){finished++},align(clock){aligned=clock}});
 const heard=await clock;
 assert.deepEqual(starts,[[1,.061]]);
 assert.equal(aligned,heard);
 context.currentTime=2;assert.ok(Math.abs(heard()-.961)<1e-10);
 source.onended();assert.equal(finished,1);
});

test('late or failed neural media leaves the full original WAV in the Rocketbox call',async t=>{
 const prev=globalThis.window;
 t.after(()=>{stopSpeech();globalThis.window=prev});
 const starts=[];let finished=0;
 globalThis.window={AudioContext:class{
   state='running';currentTime=1;destination={};
   async decodeAudioData(){return {duration:3}}
   createAnalyser(){return {connect(){},disconnect(){}}}
   createBufferSource(){return {connect(){},disconnect(){},start(...args){starts.push(args)},stop(){}}}
 }};
 for(const fallback of [null,{elapsed:()=>.19,finish(){finished++},align(){assert.fail('late video became authoritative')}}]){
  const clock=await new Promise(resolve=>speakLine('Привіт','uk',{wave:new ArrayBuffer(16),prepareVisual:async()=>fallback,onAudioClock:resolve}));
  assert.equal(clock(),0);
 }
 assert.deepEqual(starts,[[1,0],[1,0]]);
 assert.equal(finished,1);
});
