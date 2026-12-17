import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceCall,resemblesCallEcho} from './voice-call.js';

function setup({unsupported=false,throwOnStart=false,playback=true}={}){
  const events=[],states=[],received=[],recognizers=[],timings=[];
  let time=0,next=0,waiting=new Map(),outputs=[];
  const clock={now:()=>time,setTimeout(fn,delay){const id=++next;waiting.set(id,{fn,at:time+delay});return id},clearTimeout:id=>waiting.delete(id)};
  function advance(ms){
    const target=time+ms;
    for(;;){
      const entry=[...waiting].sort((a,b)=>a[1].at-b[1].at).find(([,v])=>v.at<=target);
      if(!entry)break;
      const [id,{at,fn}]=entry;waiting.delete(id);time=at;fn();
    }
    time=target;
  }
  class Recognition{
    constructor(){recognizers.push(this)}
    start(){
      events.push('mic:start');
      if(throwOnStart)throw Object.assign(new Error(),{name:'NotAllowedError'});
    }
    abort(){events.push('mic:abort');this.onend?.()}
  }
  const audio={
    unlock(){events.push('voice:unlock')},
    speak(text,lang,options){
      outputs.push({text,lang,options});
      events.push('voice:speak');return playback;
    },
    stop(){events.push('voice:stop')},
  };
  const host=unsupported?{}:{webkitSpeechRecognition:Recognition};
  const call=createVoiceCall({host,clock,audio,onState:state=>states.push(state),onUtterance:(text,timing)=>{received.push(text);timings.push(timing)}});
  return {events,states,received,timings,recognizers,outputs,waiting,call,advance,
    acceptMic(){call.accept({microphone:true});const mic=recognizers.at(-1);mic.onstart();return mic},
  };
}
const result=(...entries)=>entries.map(([transcript,isFinal=true])=>Object.assign([{transcript}],{isFinal}));

test('call starts with the microphone off; explicit activation requests continuous uk-UA',()=>{
  const {call,recognizers,events}=setup();
  call.accept();
  assert.equal(call.getState().active,true);
  assert.equal(call.getState().microphone,false);
  assert.deepEqual(events,['voice:unlock']);
  assert.equal(call.setMicrophone(true),true);
  const r=recognizers[0];
  assert.equal(r.lang,'uk-UA');
  assert.equal(r.continuous,true);
  assert.equal(r.interimResults,false);
  assert.equal(call.getState().listening,false);
  r.onaudiostart();
  assert.equal(call.getState().listening,true);
  r.onaudioend();
  assert.equal(call.getState().listening,false);
  call.setMicrophone(false);
  assert.deepEqual(events,['voice:unlock','mic:start','mic:abort']);
  assert.equal(call.getState().recognition,'idle');
});

test('one completed transcript per browser final; interim, repeated and invalid finals do not send',()=>{
  const s=setup();
  const r=s.acceptMic();
  r.onresult({resultIndex:0,results:result(['Пр',false])});
  r.onresult({resultIndex:0,results:result([' Привіт '])});
  r.onresult({resultIndex:0,results:result(['Привіт'],['Як справи?'],[' '])});
  assert.deepEqual(s.received,['Привіт','Як справи?']);
});

test('speech-start immediately cuts playback; isolated real interrupt sends once and matching echo is discarded',()=>{
  const s=setup(),r=s.acceptMic();
  s.call.speak('Привіт, розкажи, як минув день.');
  s.outputs[0].options.onStart();
  assert.equal(s.call.getState().speaking,true);
  r.onspeechstart();
  assert.equal(s.events.at(-1),'voice:stop');
  assert.equal(s.call.getState().speaking,false);
  s.advance(2000);
  r.onresult({resultIndex:0,results:result(['Розкажи як минув день'])});
  assert.deepEqual(s.received,[]);
  r.onspeechstart();
  r.onresult({resultIndex:1,results:result(['Розкажи як минув день'],['Гарно, я бачила друзів.'])});
  assert.deepEqual(s.received,['Гарно, я бачила друзів.']);
  assert.equal(s.outputs[0].lang,'uk');
});

test('echo heuristic does not mistake a short conversational answer for a longer reply',()=>{
  assert.equal(resemblesCallEcho('Так','Так, розкажи як минув день'),false);
  assert.equal(resemblesCallEcho('розкажи як минув день','Так, розкажи як минув день'),true);
  assert.equal(resemblesCallEcho('розкажи як минув день сьогодні','Так, розкажи як минув день сьогодні'),true);
  assert.equal(resemblesCallEcho('Мав хороший день','Як минув твій день?'),false);
});

test('unsupported or denied recognition switches to text with no implicit retry; explicit retry is possible',()=>{
  for(const [options,error] of [[{unsupported:true},'unsupported'],[{throwOnStart:true},'not-allowed'],[{},'network']]){
    const s=setup(options);
    s.call.accept({microphone:true});
    s.recognizers.at(-1)?.onerror?.({error});
    assert.equal(s.call.getState().active,true);
    assert.equal(s.call.getState().recognition,'text-only');
    assert.equal(s.call.getState().error,error);
    assert.equal(s.call.getState().microphone,false);
    assert.equal(s.waiting.size,0);
    s.advance(60000);
    assert.equal(s.recognizers.length,options.unsupported?0:1);
    if(!options.unsupported&&!options.throwOnStart){
      assert.equal(s.call.setMicrophone(true),true);
      assert.equal(s.recognizers.length,2);
    }
    s.call.end();
  }
});

test('continuous recognition restarts after silence, but stops retrying after repeated churn',()=>{
  const s=setup();
  s.acceptMic().onerror({error:'no-speech'});
  s.advance(249);
  assert.equal(s.recognizers.length,1);
  s.advance(1);
  assert.equal(s.recognizers.length,2);
  for(const time of [500,1000,2000]){
    const r=s.recognizers.at(-1);
    r.onstart();
    r.onend();
    s.advance(time);
  }
  s.recognizers.at(-1).onstart();
  s.recognizers.at(-1).onend();
  assert.equal(s.call.getState().recognition,'text-only');
  assert.equal(s.call.getState().error,'service-unavailable');
  assert.equal(s.waiting.size,0);
});

test('ending clears restart/start/playback timers and rejects old callbacks after a new call',()=>{
  const s=setup(),mic=s.acceptMic(),gotResult=mic.onresult;
  s.call.speak('Побачимося');
  const speech=s.outputs[0].options;
  mic.onend();
  s.call.end();
  s.advance(60000);
  assert.equal(s.waiting.size,0);
  assert.equal(s.recognizers.length,1);
  assert.equal(s.call.getState().active,false);
  assert.equal(s.call.getState().speaking,false);

  s.acceptMic();
  gotResult({resultIndex:0,results:result(['Застарілий текст'])});
  speech.onStart();
  assert.deepEqual(s.received,[]);
  assert.equal(s.call.getState().speaking,false);
});

test('speech status follows audible playback and no reply leaves microphone text fallback usable',()=>{
  const s=setup({playback:false});
  s.call.accept();
  assert.equal(s.call.speak('Привіт'),false);
  assert.equal(s.call.getState().speaking,false);
  assert.equal(s.call.getState().error,'speech-unavailable');
  assert.equal(s.waiting.size,0);
});

test('Web Speech measures final from speech end without inventing a missing timestamp',()=>{
 const s=setup(),r=s.acceptMic();
 r.onspeechstart();s.advance(300);r.onspeechend();s.advance(100);
 r.onresult({resultIndex:0,results:result(['Я вдома'])});
 r.onspeechstart();s.advance(200);
 r.onresult({resultIndex:1,results:result(['Я вдома'],['Я читаю'])});
 assert.deepEqual(s.timings,[{source:'web-speech',speechEndedAt:300,recognizedAt:400},{source:'web-speech',speechEndedAt:undefined,recognizedAt:600}]);
});
