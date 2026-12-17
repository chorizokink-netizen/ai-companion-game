import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceCall,resemblesCallEcho} from './voice-call.js';
import {CALL_TURN_QUIET_MS as quietMs} from './call-turn-queue.js';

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
  assert.equal(r.interimResults,true);
  assert.equal(call.getState().listening,false);
  r.onaudiostart();
  assert.equal(call.getState().listening,true);
  r.onaudioend();
  assert.equal(call.getState().listening,false);
  call.setMicrophone(false);
  assert.deepEqual(events,['voice:unlock','mic:start','mic:abort']);
  assert.equal(call.getState().recognition,'idle');
});

test('final fragments are joined once; interim, repeated and invalid results do not send',()=>{
  const s=setup();
  const r=s.acceptMic();
  r.onresult({resultIndex:0,results:result(['Пр',false])});
  r.onresult({resultIndex:0,results:result([' Привіт '])});
  r.onresult({resultIndex:0,results:result(['Привіт'],['Як справи?'],[' '])});
  s.advance(quietMs-1);assert.deepEqual(s.received,[]);
  s.advance(1);assert.deepEqual(s.received,['Привіт Як справи?']);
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
  s.advance(quietMs);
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
 s.advance(quietMs-100);
 r.onspeechstart();s.advance(200);
 r.onresult({resultIndex:1,results:result(['Я вдома'],['Я читаю'])});
 s.advance(quietMs);
 assert.deepEqual(s.timings,[{source:'web-speech',speechEndedAt:300,recognizedAt:400},{source:'web-speech',speechEndedAt:undefined,recognizedAt:1150}]);
});

test('a 450 ms pause midway through a thought does not turn two fragments into two replies',()=>{
 const s=setup(),r=s.acceptMic();
 r.onspeechstart();s.advance(300);r.onspeechend();
 r.onresult({resultIndex:0,results:result(['Я хотів сказати'])});
 s.advance(450);
 r.onspeechstart();s.advance(230);
 assert.equal(s.call.hasPendingTurn(),true);assert.deepEqual(s.received,[]);
 r.onspeechend();s.advance(80);
 r.onresult({resultIndex:1,results:result(['Я хотів сказати'],['що поїду завтра.'])});
 s.advance(quietMs-81);assert.deepEqual(s.received,[]);
 s.advance(1);assert.deepEqual(s.received,['Я хотів сказати що поїду завтра.']);
 assert.equal(s.call.hasPendingTurn(),false);
});

test('native final can arrive after quiet window; send as soon as it arrives instead of waiting twice',()=>{
 const s=setup(),r=s.acceptMic();
 r.onspeechstart();s.advance(450);r.onspeechend();s.advance(quietMs+150);
 r.onresult({resultIndex:0,results:result(['Пізній результат'])});
 s.advance(0);assert.deepEqual(s.received,['Пізній результат']);
});

test('silent reconnect preserves completed fragments; muting or typing discards pending voice',()=>{
 const s=setup(),first=s.acceptMic();
 first.onresult({resultIndex:0,results:result(['До перерви'])});first.onend();
 s.advance(250);
 const second=s.recognizers.at(-1);second.onstart();second.onspeechstart();s.advance(400);
 second.onspeechend();second.onresult({resultIndex:0,results:result(['після перерви'])});
 s.advance(quietMs);assert.deepEqual(s.received,['До перерви після перерви']);
 second.onresult({resultIndex:1,results:result(['після перерви'],['не надсилати'])});
 s.call.cancelPendingTurn();s.advance(1000);
 second.onresult({resultIndex:2,results:result(['після перерви'],['не надсилати'],['ще раз'])});
 s.call.setMicrophone(false);s.advance(1000);
 assert.deepEqual(s.received,['До перерви після перерви']);
});

test('a trailing connector permits a longer mid-sentence pause',()=>{
 const s=setup(),r=s.acceptMic();
 r.onspeechstart();s.advance(300);r.onspeechend();
 r.onresult({resultIndex:0,results:result(['Я залишився вдома, тому що'])});
 s.advance(900);
 assert.deepEqual(s.received,[]);
 r.onspeechstart();s.advance(400);r.onspeechend();
 r.onresult({resultIndex:1,results:result(['Я залишився вдома, тому що'],['надворі було холодно.'])});
 s.advance(quietMs);assert.deepEqual(s.received,['Я залишився вдома, тому що надворі було холодно.']);
});

test('a VAD event without any final expires so idle nudges can resume',()=>{
 const s=setup(),r=s.acceptMic();
 r.onspeechstart();s.advance(100);r.onspeechend();
 assert.equal(s.call.hasPendingTurn(),true);
 s.advance(2499);assert.equal(s.call.hasPendingTurn(),true);
 s.advance(1);assert.equal(s.call.hasPendingTurn(),false);
 s.advance(15_000);assert.deepEqual(s.received,[]);
 r.onspeechstart();r.onspeechend();
 r.onresult({resultIndex:0,results:result(['Я знову тут.'])});
 s.advance(quietMs);assert.deepEqual(s.received,['Я знову тут.']);
});
