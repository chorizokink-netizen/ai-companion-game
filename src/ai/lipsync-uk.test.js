import test from 'node:test';
import assert from 'node:assert/strict';
import {browserMouth,serverMouth,serverTiming,LipsyncUk} from './lipsync-uk.mjs';

test('browser clock waits until speech starts and can realign at a word boundary',()=>{
 const clock=browserMouth('Мамо, привіт!');
 assert.equal(clock.sample(2000).to,'sil');
 clock.start(1000);
 assert.equal(clock.sample(1030).to,'PP');
 clock.boundary(6,2250);
 assert.equal(clock.sample(2275).to,'PP');
});

test('browser-only Ukrainian estimator keeps a viseme and timing per span',()=>{
 const result=new LipsyncUk().wordsToVisemes('Мама й тато.');
 assert(result.visemes.includes('PP'));
 assert.equal(result.visemes.length,result.durations.length);
 assert.equal(result.visemes.length,result.times.length);
});

test('server track is authoritative, with compatible older API fallback',()=>{
 const track={visemes:['viseme_aa','viseme_PP','viseme_O'],vtimes:[0,120,240],vdurations:[120,120,160]};
 const legacy=[{id:'A',atMs:0},{id:'MBP',atMs:120},{id:'O',atMs:240}];
 assert.deepEqual(serverTiming(track,legacy,400,'Привіт').visemes,['aa','PP','O']);
 assert.deepEqual(serverTiming(null,legacy,400,'Привіт').visemes,['aa','PP','O']);
 assert.deepEqual(serverTiming({...track,vtimes:[0,999,1]},legacy,400,'Привіт').visemes,['aa','PP','O']);
 let seconds=.17;
 const head=serverMouth(track,legacy,()=>seconds,400,'Мамо!');
 assert.equal(head.sample().to,'PP');
 seconds=.29;
 assert.equal(head.sample().to,'O');
 seconds=1;
 assert.equal(head.sample().to,'sil');
});

const alignedTrack=(rows)=>({
 visemes:rows.map(([name])=>'viseme_'+name),
 vtimes:rows.map(([,at])=>at),
 vdurations:rows.map(([,,length])=>length)
});
const weight=(sample,name)=>(sample.from===name?1-sample.mix:0)+(sample.to===name?sample.mix:0);

test('WAV clock crossfades through word joins and does not reopen a mouth after a real gap',()=>{
 let time=0;
 const cues=[{id:'A',atMs:10},{id:'MBP',atMs:80},{id:'SIL',atMs:130},{id:'O',atMs:260},{id:'SIL',atMs:350}];
 const sample=serverMouth(null,cues,()=>time/1000,460).sample;
 time=79.9;const before=sample();
 time=80.1;const after=sample();
 assert.deepEqual([before.from,before.to,after.from,after.to],['aa','PP','aa','PP']);
 assert(Math.abs(before.mix-after.mix)<.02);
 time=105;assert.equal(weight(sample(),'PP'),1);
 time=190;assert.equal(weight(sample(),'sil'),1);
 time=260;assert.equal(weight(sample(),'PP'),0);
 assert(weight(sample(),'O')>.4);
 time=460;assert.equal(weight(sample(),'sil'),1);
 time=-5;assert.equal(weight(sample(),'sil'),1);
});

test('one Piper alignment frame is visible at 30Hz without advancing more than 22ms',()=>{
 let time=0;
 const track=alignedTrack([['sil',0,100],['U',100,23],['sil',123,177]]);
 const sample=serverMouth(track,[],()=>time/1000,300).sample;
 time=78;assert.equal(weight(sample(),'U'),0);
 time=145;assert.equal(weight(sample(),'U'),0);
 for(let phase=0;phase<34;phase++){
   let strongest=0;
   for(time=phase;time<300;time+=1000/30)strongest=Math.max(strongest,weight(sample(),'U'));
   assert(strongest>.7,'missed the isolated vowel at render phase '+phase+' ms');
 }
});

test('WAV clock stays neutral after hang-up or if the audio clock has no finite time',()=>{
 const track=alignedTrack([['aa',0,100],['sil',100,100]]);
 let time=1;
 const sample=serverMouth(track,[],()=>time,200).sample;
 assert.equal(weight(sample(),'sil'),1);
 time=NaN;assert.equal(weight(sample(),'sil'),1);
});

test('both real Piper Ukrainian speakers carry all requested lip sounds at 30Hz',{
 skip:!process.env.PIPER_MODEL,
},async t=>{
 const {createCallVoice}=await import('../../server/call/voice.mjs');
 const voice=createCallVoice({env:{...process.env,CALL_TTS:'piper'}});
 t.after(()=>voice.close());assert.equal(await voice.warmup(),true);
 const text='А, о, у, і, ма, па, ва, фа.';
 for(const companion of ['female','male']){
   const phrase=await voice.synthesize({text,language:'uk-UA',companion});
   assert.equal(phrase.engine,'piper');
   assert.equal(phrase.timing,'aligned');
   let time=0;
   const sample=serverMouth(phrase.talkingHead,phrase.visemes,()=>time/1000,phrase.durationMs,text).sample;
   for(const name of ['aa','O','U','I','PP','FF']){
     for(const phase of [0,8,16,24]){
       let strongest=0;
       for(time=phase;time<phrase.durationMs;time+=1000/30)strongest=Math.max(strongest,weight(sample(),name));
       assert(strongest>.7,`${companion} did not show ${name} with a ${phase}ms frame phase`);
     }
   }
   for(const name of ['PP','FF']){
     const {visemes,vtimes,vdurations}=phrase.talkingHead;
     assert(visemes.filter(v=>v==='viseme_'+name).length>=2);
     visemes.forEach((v,i)=>{
       if(v!=='viseme_'+name)return;
       time=vtimes[i]+vdurations[i]/2;
       assert(weight(sample(),name)>.8);
     });
   }
   time=phrase.durationMs-20;assert.equal(weight(sample(),'sil'),1);
 }
});

test('source PCM closes sustained estimated vowels in real inter-word quiet',()=>{
  const pcm=new Float32Array(4000);
  pcm.fill(.12,100,1000);pcm.fill(.11,1180,3800);
  const buffer={sampleRate:1000,numberOfChannels:1,getChannelData:()=>pcm};
  let t=0;
  const mouth=serverMouth(null,null,()=>t/1000,4000,'Аааааа оооооо','uk',buffer);
  t=800;assert.notEqual(mouth.sample().to,'sil');
  t=1024;assert.deepEqual(mouth.sample(),{from:'sil',to:'sil',mix:1});
  t=1100;assert.deepEqual(mouth.sample(),{from:'sil',to:'sil',mix:1});
  t=1350;assert.notEqual(mouth.sample().to,'sil');
  t=3900;assert.deepEqual(mouth.sample(),{from:'sil',to:'sil',mix:1});
});

test('browser Piper vowels follow measured sentence gaps rather than a global text rate',()=>{
  const pcm=new Float32Array(2200);
  pcm.fill(.12,60,310);pcm.fill(.11,780,960);pcm.fill(.1,1470,2030);
  const buffer={sampleRate:1000,numberOfChannels:1,getChannelData:()=>pcm};
  let t=0;
  const mouth=serverMouth(null,null,()=>t/1000,2200,'А. О. У.','uk',buffer);
  for(const [at,to] of [[120,'aa'],[350,'sil'],[820,'O'],[1200,'sil'],[1700,'U']]){
    t=at;assert.equal(mouth.sample().to,to);
  }
});
