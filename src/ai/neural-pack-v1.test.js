import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadBestNeuralManifest,neuralCacheRequested,neuralPackRevision,neuralPortraitFor,neuralPackMessage,pickNeuralClip,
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

test('requests v4 by default then descends at each missing revision, with voice, HD and SD overrides',async()=>{
 const sd=data(),hd={...data(),version:2,width:720,height:1280},v3={...hd,version:3},v4=extendedData();
 const routes=(available,fetches)=>async url=>{
   const revision=Number(/v([1-4])\//.exec(url.pathname)[1]);
   fetches.push(revision);
   return available.includes(revision)?new Response(JSON.stringify([sd,hd,v3,v4][revision-1])):new Response(null,{status:404});
 };
 const path='/game/';
 assert.equal(neuralPackRevision('?video=neural'),4);
 assert.equal(neuralPackRevision('?video=neural&pack=voice'),3);
 assert.equal(neuralPackRevision('?video=neural&pack=hd'),2);
 assert.equal(neuralPackRevision('?video=neural&pack=sd'),1);
 for(const [suffix,available,version,expected] of [
   ['v4',[1,2,3,4],4,[4]],['missing-v4',[1,2,3],4,[4,3]],['cached-v1-only',[1],4,[4,3,2,1]],
   ['pinned-hd',[1,2,3],2,[2]],['pinned-sd',[1,2,3],1,[1]],
 ]){
   const fetches=[];
   const result=await loadBestNeuralManifest('mira-1',{base:path,origin:'https://'+suffix+'.example/',
     version,fetcher:routes(available,fetches)});
   assert.deepEqual(fetches,expected);
   assert.equal(result.version,expected.at(-1));
   assert.match(result.assets.listen.url,new RegExp('/v'+result.version+'/mira-1/listen\\.mp4$'));
 }
});

test('v2 prefetch never activates an old V1-only worker handler',async()=>{
 const worker=new EventTarget();
 const messages=[];
 worker.controller={postMessage(message,[port]){
   messages.push(message);
   port.postMessage({...message,ok:true,bytes:5000});port.close();
 }};
 const nav={serviceWorker:worker};
 const warm=await prefetchNeuralPack('mira-1',{version:2,navigator:nav,timeoutMs:1000});
 assert.equal(warm,true);
 assert.deepEqual(messages,[{type:'NEURAL_PACK_PREFETCH_V2',portraitId:'mira-1'}]);
});

test('v3 prefetch uses its own wire request rather than loading older packs implicitly',async()=>{
 const worker=new EventTarget();
 const messages=[];
 worker.controller={postMessage(message,[port]){
   messages.push(message);
   port.postMessage({...message,ok:true,bytes:5000});port.close();
 }};
 const nav={serviceWorker:worker};
 const warm=await prefetchNeuralPack('mira-1',{version:3,navigator:nav,timeoutMs:1000});
 assert.equal(warm,true);
 assert.deepEqual(messages,[{type:'NEURAL_PACK_PREFETCH_V3',portraitId:'mira-1'}]);
});

function extendedData(){
 const base=data();
 return {...base,version:4,width:720,height:1280,phrases:Array.from({length:53},(_,index)=>({
   ...clip('phrase-'+index+'.mp4'),id:'phrase-'+index,text:index===23?'Радий тебе бачити!':'Привіт '+index,tags:[],
   ...(index>=23?{tier:'background'}:{})
 }))};
}

test('v4 selects the added talk clip and bounds the distinct startup tier',()=>{
 const version4=extendedData(), uri=path.replace('/v1/', '/v4/');
 const parse=()=>readNeuralManifest(version4,'mira-1',uri,4,20_000);
 assert.equal(pickNeuralClip(parse(),'  РАДИЙ тебе бачити…  ','uk').clip.tier,'background');
 assert.equal(pickNeuralClip(parse(),'Я сьогодні радий тебе бачити знову.','uk',{near:true}),null);
 assert.equal(parse().phrases[22].tier,undefined);
 const priority=[...Object.values(version4.assets),...version4.phrases.slice(0,23)];
 for(const entry of priority.slice(0,6))entry.bytes=1_999_700;
 assert.throws(parse,/startup/);
 for(const entry of priority.slice(0,6))entry.bytes=1000;
 delete version4.phrases[23].tier;
 assert.throws(parse,/tier/);
});

test('v4 issues independent wire requests for starter and deferred downloads',async()=>{
 const worker=new EventTarget(),messages=[];
 worker.controller={postMessage(message,[port]){
   messages.push(message.type);
   port.postMessage({...message,ok:true,bytes:5000});port.close();
 }};
 const nav={serviceWorker:worker};
 const warm=await prefetchNeuralPack('mira-1',{version:4,navigator:nav,timeoutMs:1000});
 const deferred=await prefetchNeuralPack('mira-1',{version:4,background:true,navigator:nav,timeoutMs:1000});
 assert.equal(warm,true); assert.equal(deferred,true);
 assert.equal(await prefetchNeuralPack('mira-1',{version:3,background:true,navigator:nav}),false);
 assert.deepEqual(messages,['NEURAL_PACK_PREFETCH_V4','NEURAL_PACK_PREFETCH_V4_BACKGROUND']);
});

test('accepts 540×960 only with the explicit builder-verified mobile v4 variant',()=>{
 const mobile={...extendedData(),width:540,height:960};
 assert.throws(()=>readNeuralManifest(mobile,'mira-1',path,4));
 const pack=readNeuralManifest(mobile,'mira-1',path,4,0,'mobile-540');
 assert.equal(pack.width,540);
 assert.equal(pack.phrases[0].revision,'v3');
 assert.equal(pack.phrases[0].mobile,true);
 assert.throws(()=>readNeuralManifest({...mobile,width:720},'mira-1',path,4,0,'mobile-540'));
 assert.throws(()=>readNeuralManifest(data(),'mira-1',path,1,0,'mobile-540'));
});

test('checked graded 720×1280 pairs require a valid hashed AAC sidecar',()=>{
 const hd=extendedData();
 const sha256='d'.repeat(64);
 const audio={bytes:2048,sha256};
 const paired={...hd,phrases:hd.phrases.map(reply=>({...reply,audio}))};
 const pack=readNeuralManifest(paired,'mira-1',path,4,0,'mobile-720');
 assert.equal(pack.width,720);
 assert.equal(pack.height,1280);
 assert.deepEqual(pack.phrases[0].audio,{...audio,type:'audio/mp4',url:new URL(pack.phrases[0].file.replace(/\.mp4$/,'.m4a'),path).href});
 assert.throws(()=>readNeuralManifest(hd,'mira-1',path,4,0,'mobile-720'),/Bad neural audio/);
 assert.throws(()=>readNeuralManifest({...paired,height:960},'mira-1',path,4,0,'mobile-720'),/Bad neural manifest/);
 assert.throws(()=>readNeuralManifest({...paired,phrases:paired.phrases.map(reply=>({...reply,audio:{bytes:100,sha256}}))},
   'mira-1',path,4,0,'mobile-720'),/Bad neural audio/);
});

test('V8 accepts the complete six-face-compatible state set and refuses unverified or legacy substitutes',()=>{
 const root=new URL('https://game.test/video-mode/media-v8-720-aabbccdd11223344/neural-packs/v8/mira-1/');
 const sha256='1234'.repeat(16);
 const media=(name,bytes=50_000)=>({file:name+'.mp4',bytes,sha256,durationMs:2000});
 const keys=['listen','think','smile','empathy','greet','farewell','quiet-laugh','surprise','nod','no','side-glance','yawn','night-listen','night-smile'];
 const assets=Object.fromEntries(keys.map(key=>[key,media(key==='greet'?'hello':key==='farewell'?'nod':key)]));
 const complete={version:8,portraitId:'mira-1',actor:'mira',width:720,height:1280,assets,phrases:[]};
 const read=data=>readNeuralManifest(data,'mira-1',root,8,900,'mobile-720');
 const parsed=read(complete);
 assert.equal(parsed.version,8);
 assert.equal(parsed.phrases.length,0);
 assert.equal(parsed.assets.greet.url,root.href+'hello.mp4');
 assert.equal(parsed.assets.farewell.url,root.href+'nod.mp4');
 assert.equal(parsed.assets['night-listen'].source,'leonid-v8');
 assert.equal(new Set(Object.values(parsed.assets).map(c=>c.url)).size,13);
 assert.throws(()=>read({...complete,version:4}),/Bad V8 neural manifest/);
 assert.throws(()=>read({...complete,assets:{...assets,smile:undefined}}),/Bad neural clip/);
 assert.throws(()=>read({...complete,assets:{...assets,smile:assets.listen}}),/Duplicate V8/);
 assert.throws(()=>read({...complete,assets:{...assets,greet:{...assets.greet,voiced:true}}}),/Voiced V8 state/);
 assert.throws(()=>read({...complete,assets:{...assets,'day-to-night':media('day-to-night')}}),/Incomplete V8 light transitions/);
 assert.equal(read({...complete,assets:{...assets,'day-to-night':media('day-to-night'),'night-to-day':media('night-to-day')}}).assets['day-to-night'].file,'day-to-night.mp4');
 const quiet={...media('say-hello'),id:'intro-day',text:'Привіт!',tags:[]};
 assert.throws(()=>read({...complete,phrases:[quiet]}),/Bad V8 voiced clip/);
 const audio={bytes:1700,sha256};
 const spoken=read({...complete,phrases:[{...quiet,audio}]}).phrases[0];
 assert.equal(spoken.audio.url,root.href+'say-hello.m4a');assert.equal(spoken.revision,'v8');
 assert.throws(()=>read({...complete,phrases:[{...quiet,file:assets.listen.file,audio}]}),/Duplicate V8/);
});
