import test from 'node:test';
import assert from 'node:assert/strict';
import {
  neuralCacheRequested,neuralPortraitFor,neuralPackMessage,pickNeuralClip,
  prefetchNeuralPack,readNeuralManifest,
} from './neural-pack-v1.js';

const clip=file=>({file,bytes:1000,sha256:'a'.repeat(64),durationMs:1400});
const keys=['listen','think','smile','empathy','greet','farewell'];
const candidates=[
 ['hello','Привіт!',['greet']],
 ['how-are-you','Як ти?',['question']],
 ['sorry','Мені шкода.',['empathy']],
 ['bye','До зустрічі!',['farewell']],
 ['yes','Так.',['agree']],
];
const data=()=>({version:1,portraitId:'mira-1',actor:'mira',width:360,height:640,
  assets:Object.fromEntries(keys.map(id=>[id,clip(id+'.mp4')])),
  phrases:candidates.map(([id,text,tags])=>({...clip('line-'+id+'.mp4'),id,text,tags})),
});
const path='https://test.example/ai-companion-game/neural-packs/v1/mira-1/';
const parse=manifest=>readNeuralManifest(manifest,'mira-1',path);

test('aligns the experimental URL mode with Pavel without committing any candidate selection',()=>{
 const storage={getItem:()=>null};
 assert.equal(neuralCacheRequested('',storage),false);
 assert.equal(neuralCacheRequested('?video=3d',{getItem:()=> 'on'}),false);
 assert.equal(neuralCacheRequested('?video=neural',storage),true);
 assert.equal(neuralPortraitFor('female','?portrait=mira-3'),'mira-3');
 assert.equal(neuralPortraitFor('male','?portrait=mira-3'),'marko-1');
 assert.equal(neuralPortraitFor('male','?portrait=//attacker.example/file'),'marko-1');
});

test('accepts only scoped, bounded manifests describing the selected portrait',()=>{
 const manifest=parse(data());
 assert.equal(manifest.assets.listen.url,path+'listen.mp4');
 assert.equal(manifest.phrases.length,5);
 assert.throws(()=>parse({...data(),actor:'mark'}));
 assert.throws(()=>parse({...data(),height:1280}));
 const forged=data();
 forged.assets.listen.file='https://x.example/outside.mp4';
 assert.throws(()=>parse(forged));
 const duplicate=data();
 duplicate.assets.think.file=duplicate.assets.listen.file;
 assert.throws(()=>parse(duplicate));
 const over=data();
 for(const item of Object.values(over.assets))item.bytes=2_500_000;
 assert.throws(()=>parse(over));
});

test('requires a question-safe exact Ukrainian match to use recorded voice',()=>{
 const manifest=parse(data());
 assert.equal(pickNeuralClip(manifest,'   пРиВіТ…  ','uk').clip.id,'hello');
 assert.equal(pickNeuralClip(manifest,'Як  ти?','uk').exact,true);
 assert.equal(pickNeuralClip(manifest,'Як ти.','uk'),null);
 assert.equal(pickNeuralClip(manifest,'Привіт!','pl'),null);
 assert.equal(pickNeuralClip(manifest,'Привіт! Як пройшов твій день?','uk'),null);
});

test('falls back visually only for compatible intent, without overriding meaning',()=>{
 const manifest=parse(data());
 assert.deepEqual(pickNeuralClip(manifest,'Мені так шкода, що день був важким.','uk',{near:true}),
   {clip:manifest.phrases[2],exact:false});
 assert.equal(pickNeuralClip(manifest,'Я не погоджуюся.','uk',{near:true}),null);
 assert.equal(pickNeuralClip(manifest,'Хочеш поговорити?','uk',{near:true}),null);
 assert.equal(pickNeuralClip(manifest,'Розкажи мені про свою кімнату.','uk',{near:true}),null);
});

test('prefetches only the requested portrait once, using the SW acknowledgement',async()=>{
 const worker=new EventTarget();
 let times=0;
 worker.controller={postMessage(message,[port]){
   times++;
   assert.deepEqual(message,{type:neuralPackMessage,portraitId:'mira-1'});
   port.postMessage({...message,ok:true,bytes:42000,alreadyCached:false});
   port.close();
 }};
 const nav={serviceWorker:worker};
 const first=prefetchNeuralPack('mira-1',{navigator:nav,timeoutMs:1000});
 const second=prefetchNeuralPack('mira-1',{navigator:nav,timeoutMs:1000});
 assert.equal(first,second);
 assert.equal(await first,true);
 assert.equal(times,1);
 assert.equal(await prefetchNeuralPack('mira-9',{navigator:nav}),false);
});
