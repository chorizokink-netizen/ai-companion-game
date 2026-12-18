import test from 'node:test';
import assert from 'node:assert/strict';
import {primePreviewBrowserVoice,playPreviewBrowserVoice,previewVoiceStartGate,whileVoiceActive} from './browser-voice.mjs';

function platform(voices=[{lang:'uk-UA',localService:true}]){
  const calls=[];
  const engine={
    getVoices:()=>voices,resume(){},speaking:false,pending:false,
    speak(u){this.current=u;calls.push(['speak',u.text]);},
    cancel(){calls.push(['cancel']);},
  };
  return {host:{speechSynthesis:engine,SpeechSynthesisUtterance:class{constructor(text){this.text=text;}}},calls,engine};
}
function deadline(){
  const state={now:0,fallback:0,stops:0,callback:null};
  const controller=new AbortController();
  const gate=previewVoiceStartGate({signal:controller.signal,now:()=>state.now,
    schedule:(fn,delay)=>{assert.equal(delay,1500);state.callback=fn;return 1;},
    unschedule:()=>{},
    playBrowser:()=>{++state.fallback;return {started:true,finished:true};},
    stopPiper:()=>{++state.stops;}});
  return {state,controller,gate};
}

test('playable Piper before 1.5 s owns the turn, including a queued timeout',async()=>{
  const {state,gate}=deadline();state.now=1499;
  const handle={cancel(){}};
  assert.equal(gate.startPiper(()=>handle),handle);
  state.callback();assert.equal(state.fallback,0);assert.equal(state.stops,0);
  assert.deepEqual(await gate.outcome,{started:false,finished:false});
});
test('late Piper cannot play even if the native deadline callback has not run yet',async()=>{
  const {state,gate}=deadline();state.now=1500;
  let piper=0;
  assert.equal(gate.startPiper(()=>++piper),null);
  state.callback();
  assert.equal(piper,0);assert.equal(state.fallback,1);assert.equal(state.stops,1);
  assert.deepEqual(await gate.outcome,{started:true,finished:true});
});
test('a failed attempt to start PCM leaves the browser deadline available',async()=>{
  const {state,gate}=deadline();state.now=1000;
  assert.equal(gate.startPiper(()=>null),null);
  state.callback();
  assert.equal(state.fallback,1);
  assert.deepEqual(await gate.outcome,{started:true,finished:true});
});
test('hanging up before readiness cannot launch either engine',async()=>{
  const {state,gate,controller}=deadline();controller.abort();state.callback();
  assert.equal(gate.startPiper(()=>assert.fail()),null);assert.equal(state.fallback,0);
  assert.deepEqual(await gate.outcome,{started:false,finished:false});
});
test('uses the exact text, selects a verified local Ukrainian voice, waits for onstart and onend',async()=>{
  const local={lang:'uk-UA',localService:true};
  const {host,engine,calls}=platform([{lang:'en-US',localService:true},{lang:'uk-UA',localService:false},local]);
  let starts=0;const line='Мурка спить. Побачимося о 18:30?';
  const finished=playPreviewBrowserVoice(line,{host,level:()=>({volume:.35,rateScale:.9}),onStart:()=>starts++});
  assert.equal(starts,0);assert.deepEqual(calls,[['speak',line]]);
  assert.equal(engine.current.voice,local);assert.equal(engine.current.lang,'uk-UA');assert.equal(engine.current.volume,.35);
  engine.current.onstart();assert.equal(starts,1);engine.current.onend();
  assert.deepEqual(await finished,{started:true,finished:true});
  assert.equal(engine.current.onend,null);
});
test('missing locale, remote-only voice, muted session or busy engine do not claim audio',async()=>{
  const absent=platform([{lang:'en-US',localService:true},{lang:'uk-UA',localService:false}]);
  const muted=platform();
  const busy=platform();busy.engine.speaking=true;
  const unavailable={};
  for(const [fixture,volume] of [[absent,1],[muted,0],[busy,1],[unavailable,1]]){
    assert.deepEqual(await playPreviewBrowserVoice('Привіт',{host:fixture.host??{},level:()=>({volume})}),{started:false,finished:false});
    assert.deepEqual(fixture.calls??[],[]);
  }
});
test('muting or hanging up stops only the owned utterance and ignores late browser events',async()=>{
  for(const via of ['mute','abort']){
    const {host,engine,calls}=platform();const controller=new AbortController();let gain,starts=0;
    const finished=playPreviewBrowserVoice('Тест',{host,signal:controller.signal,
      level:()=>({volume:1}),onStart:()=>starts++,onLevel:cb=>gain=cb});
    const late=engine.current.onstart;
    if(via==='mute')gain(0);else controller.abort();
    late();
    assert.deepEqual(await finished,{started:false,finished:false});
    assert.deepEqual(calls,[['speak','Тест'],['cancel']]);assert.equal(starts,0);assert.equal(gain,null);
  }
});
test('browser end without output and browser errors are not playback success',async()=>{
  for(const action of ['onend','onerror']){
    const {host,engine}=platform();
    const finished=playPreviewBrowserVoice('Тест',{host,level:()=>({volume:1})});
    engine.current[action]();
    assert.deepEqual(await finished,{started:false,finished:false});
  }
});
test('late Web Audio decode completion and rejection are consumed after cancelling the turn',async()=>{
  const controller=new AbortController();
  let fail;
  const waiting=whileVoiceActive(new Promise((_,reject)=>fail=reject),controller.signal);
  controller.abort();
  assert.equal(await waiting,undefined);
  fail(Error('decode complete after fallback'));
});


test('trusted gesture primes iOS through one silent local utterance, not getVoices alone',()=>{
  const {host,engine,calls}=platform();
  primePreviewBrowserVoice(host);
  assert.deepEqual(calls,[['speak','а']]);
  assert.equal(engine.current.volume,0);
  assert.equal(engine.current.voice.localService,true);
  engine.current.onend();
  primePreviewBrowserVoice(host);
  assert.equal(calls.length,1);
});
test('priming never sends text to a remote voice or interrupts an existing utterance',()=>{
  const remote=platform([{lang:'uk-UA',localService:false}]);
  const busy=platform();busy.engine.speaking=true;
  primePreviewBrowserVoice(remote.host);primePreviewBrowserVoice(busy.host);
  assert.deepEqual(remote.calls,[]);assert.deepEqual(busy.calls,[]);
});
