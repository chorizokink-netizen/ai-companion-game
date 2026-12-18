import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';

const worker=await readFile(new URL('./neural-pack-worker.js',import.meta.url),'utf8');
const encoder=new TextEncoder();
const hash=value=>createHash('sha256').update(value).digest('hex');
const base='https://unit.example/game/';
const bytes=Uint8Array.from({length:42},(_,i)=>i);
const ids=['mira-1','mira-2','marko-1'];
const part=file=>({file:file+'.mp4',sha256:hash(bytes),bytes:bytes.length});
function manifest(id,version=1){
  const [width,height]=version>1?[720,1280]:[360,640];
  return {version,portraitId:id,actor:id.startsWith('mira')?'mira':'mark',width,height,
    assets:Object.fromEntries(['listen','think','greet','smile','empathy','farewell'].map(state=>[state,part(state)])),
    phrases:Array.from({length:version===4?53:20},(_,i)=>({id:'phrase-'+i,text:'Привіт '+i,tags:[],...part('phrase-'+i),
      ...(version===4&&i>=23?{tier:'background'}:{})}))};
}
function mocks({alter=null}={}){
  const store=new Map(),fetches=[];
  const caches={
    has: async name=>store.has(name), keys:async()=>[...store.keys()],
    delete:async name=>store.delete(name),
    open:async name=>{
      const entries=store.get(name)??new Map();
      store.set(name,entries);
      return {put:async(url,value)=>{entries.set(url,value.clone())},match:async url=>entries.get(url)?.clone(),
        keys:async()=>[...entries.keys()].map(url=>new Request(url)),entries};
    }
  };
  const manifestBytes=Object.fromEntries([1,2,3,4].map(version=>[
    version,Object.fromEntries(ids.map(id=>[id,encoder.encode(JSON.stringify(manifest(id,version)))]))
  ]));
  const hashes=version=>Object.fromEntries(ids.map(id=>[id,hash(manifestBytes[version][id])]));
  const release={neuralPackHashes:hashes(1),neuralPackHashesV2:hashes(2),neuralPackHashesV3:hashes(3),neuralPackHashesV4:hashes(4)};
  const fetch=async request=>{
    const url=new URL(typeof request==='string'?request:request.url);
    fetches.push(url.pathname);
    if(alter){const reply=alter(url);if(reply)return reply}
    const [,version,id,file]=/v([1-4])\/([^/]+)\/([^/]+)$/.exec(url.pathname)??[];
    if(file==='manifest.json')return new Response(manifestBytes[version][id],{headers:{'content-type':'application/json'}});
    return new Response(bytes,{headers:{'content-type':'video/mp4'}});
  };
  const api=runInNewContext(worker+ '\n({neuralRange,queueNeuralPack,neuralCachedResponse,validateNeuralManifest,trimNeuralPackCaches,neuralCacheName})',
    {root:new URL(base),release,absolute:file=>new URL(file,base).href,URL,Request,Response,caches,fetch,AbortSignal,
      Uint8Array,TextDecoder,crypto:webcrypto});
  return {api,caches,fetches,store,manifestBytes};
}
test('Safari single byte ranges, including suffix and unsatisfiable',()=>{
  const {api}=mocks();
  for(const [input,expect] of [['bytes=0-1',[0,1]],['bytes=40-',[40,41]],['bytes=-2',[40,41]],['bytes=0-90',[0,41]],
    ['bytes=42-',null],['bytes=5-2',null],['bytes=0-1,2-3',null],['bytes=-0',null],['bytes=9007199254740992-',null]]){
    const value=api.neuralRange(input,42);
    assert.deepEqual(value?Array.from(value):null,expect);
  }
});
test('deduplicates downloads, serves full and partial cached video, evicts the oldest pack',async()=>{
  const {api,caches,fetches}=mocks();
  const first=api.queueNeuralPack(ids[0]);
  assert.equal(first,api.queueNeuralPack(ids[0]));
  assert.equal((await first).bytes,26*42);
  assert.equal(fetches.length,27);
  assert.equal((await api.queueNeuralPack(ids[0])).alreadyCached,true);
  assert.equal(fetches.length,27);
  const target=new URL('neural-packs/v1/mira-1/listen.mp4',base);
  const partial=await api.neuralCachedResponse(new Request(target,{headers:{Range:'bytes=0-1'}}),'mira-1');
  assert.equal(partial.status,206);
  assert.equal(partial.headers.get('content-range'),'bytes 0-1/42');
  assert.deepEqual(new Uint8Array(await partial.arrayBuffer()),bytes.slice(0,2));
  assert.equal((await api.neuralCachedResponse(new Request(target,{headers:{Range:'bytes=50-51'}}),'mira-1')).status,416);
  assert.equal((await api.neuralCachedResponse(new Request(target),'mira-1')).status,200);
  assert.equal(fetches.length,27);
  await Promise.all(ids.slice(1).map(id=>api.queueNeuralPack(id)));
  assert.equal((await caches.keys()).length,2);
  assert.equal(await caches.has(api.neuralCacheName(ids[0])),false);
});
test('failed clip never enters storage; retry reuses verified clips',async()=>{
  let poison=true;
  const {api,store,fetches}=mocks({alter:url=>{
    if(poison&&url.pathname.endsWith('/think.mp4'))
      return new Response(bytes.map(x=>255-x),{headers:{'content-type':'video/mp4'}});
  }});
  assert.equal((await api.queueNeuralPack(ids[0])).ok,false);
  const contents=store.get(api.neuralCacheName(ids[0]));
  assert.equal(contents.has(new URL('neural-packs/v1/mira-1/think.mp4',base).href),false);
  assert.equal(contents.has(new URL('neural-packs/v1/mira-1/listen.mp4',base).href),true);
  poison=false;
  assert.equal((await api.queueNeuralPack(ids[0])).ok,true);
  assert.equal(fetches.filter(path=>path.endsWith('/listen.mp4')).length,1);
});
test('rejects large, cross-directory, wrong-actor and duplicate keys',()=>{
  const {api}=mocks();
  const valid=manifest('mira-1');
  for(const bad of [
    {...valid,actor:'mark'},
    {...valid,assets:{...valid.assets,listen:{...valid.assets.listen,file:'../elsewhere.mp4'}}},
    {...valid,assets:{...valid.assets,listen:{...valid.assets.listen,bytes:2*1024*1024+1}}},
    {...valid,phrases:[...valid.phrases.slice(0,19),valid.phrases[0]]},
    {...valid,phrases:valid.phrases.slice(0,19)},
  ])assert.throws(()=>api.validateNeuralManifest(bad,'mira-1'));
});

test('v2 stages without evicting v1 on failure and keeps the selected v1 after commit',async()=>{
  let poison=true;
  const {api,caches,fetches,manifestBytes}=mocks({alter:url=>{
    if(poison&&url.pathname.endsWith('/v2/mira-1/think.mp4'))
      return new Response(bytes.map(x=>255-x),{headers:{'content-type':'video/mp4'}});
  }});
  await api.queueNeuralPack('mira-1');
  await api.queueNeuralPack('marko-1');
  await api.trimNeuralPackCaches(); // activation of a build with v2
  assert(await caches.has(api.neuralCacheName('mira-1')));
  const fail=await api.queueNeuralPack('mira-1',2);
  assert.equal(fail.ok,false);
  assert.equal((await caches.keys()).length,2);
  assert.equal(await caches.has(api.neuralCacheName('mira-1',2)),false);
  assert(await caches.has(api.neuralCacheName('mira-1')));
  assert(await caches.has(api.neuralCacheName('marko-1')));
  poison=false;
  const ok=await api.queueNeuralPack('mira-1',2);
  assert.equal(ok.bytes,26*42+manifestBytes[2]['mira-1'].byteLength);
  assert.equal(ok.ok,true);
  assert.equal((await caches.keys()).length,2);
  assert(await caches.has(api.neuralCacheName('mira-1')));
  assert(await caches.has(api.neuralCacheName('mira-1',2)));
  assert.equal(await caches.has(api.neuralCacheName('marko-1')),false);
  await api.trimNeuralPackCaches();
  const prior=fetches.length;
  for(const version of [1,2]){
    const target=new URL('neural-packs/v'+version+'/mira-1/listen.mp4',base);
    const response=await api.neuralCachedResponse(new Request(target,{headers:{Range:'bytes=-2'}}),'mira-1',version);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes.slice(-2));
  }
  assert.equal(fetches.length,prior);
});
test('activation removes uncommitted HD while leaving the exact legacy SD cache',async()=>{
  const {api,caches}=mocks();
  await api.queueNeuralPack('mira-2');
  await caches.open(api.neuralCacheName('mira-2',2));
  await api.trimNeuralPackCaches();
  assert.deepEqual(await caches.keys(),[api.neuralCacheName('mira-2')]);
});
test('v2 requires native dimensions and counts its manifest in decimal 8 MB',()=>{
  const {api}=mocks();
  const hd=manifest('mira-1',2);
  assert.throws(()=>api.validateNeuralManifest({...hd,width:360,height:640},'mira-1',2));
  const all=[...Object.values(hd.assets),...hd.phrases];
  for(const entry of all.slice(0,4))entry.bytes=1_999_700;
  const declared=all.reduce((total,entry)=>total+entry.bytes,0);
  assert.equal(api.validateNeuralManifest(hd,'mira-1',2,8_000_000-declared).total,8_000_000);
  assert.throws(()=>api.validateNeuralManifest(hd,'mira-1',2,8_000_001-declared));
});

test('v3 promotion keeps the closest v2 sibling, but failed staging leaves v1 and v2 untouched',async()=>{
  let poison=true;
  const {api,caches,fetches,manifestBytes}=mocks({alter:url=>{
    if(poison&&url.pathname.endsWith('/v3/mira-1/think.mp4'))
      return new Response(bytes.map(x=>255-x),{headers:{'content-type':'video/mp4'}});
  }});
  await api.queueNeuralPack('mira-1',1);
  await api.queueNeuralPack('mira-1',2);
  await api.trimNeuralPackCaches();
  assert.equal((await api.queueNeuralPack('mira-1',3)).ok,false);
  assert.deepEqual(await caches.keys(),[api.neuralCacheName('mira-1',1),api.neuralCacheName('mira-1',2)]);
  poison=false;
  const staged=await api.queueNeuralPack('mira-1',3);
  assert.equal(staged.bytes,26*42+manifestBytes[3]['mira-1'].byteLength);
  assert.deepEqual(await caches.keys(),[api.neuralCacheName('mira-1',2),api.neuralCacheName('mira-1',3)]);
  await api.trimNeuralPackCaches();
  const prior=fetches.length;
  for(const version of [2,3]){
    const target=new URL('neural-packs/v'+version+'/mira-1/listen.mp4',base);
    const response=await api.neuralCachedResponse(new Request(target,{headers:{Range:'bytes=0-1'}}),'mira-1',version);
    assert.equal(response.status,206);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes.slice(0,2));
  }
  assert.equal(fetches.length,prior);
});
test('v3 requires 720x1280 and includes manifest bytes in its ceiling',()=>{
  const {api}=mocks();
  const hd=manifest('mira-1',3);
  assert.throws(()=>api.validateNeuralManifest({...hd,width:360,height:640},'mira-1',3));
  assert.throws(()=>api.validateNeuralManifest({...hd,version:2},'mira-1',3));
  const all=[...Object.values(hd.assets),...hd.phrases];
  for(const entry of all.slice(0,4))entry.bytes=1_999_700;
  const declared=all.reduce((total,entry)=>total+entry.bytes,0);
  assert.equal(api.validateNeuralManifest(hd,'mira-1',3,8_000_000-declared).total,8_000_000);
  assert.throws(()=>api.validateNeuralManifest(hd,'mira-1',3,8_000_001-declared));
});

test('v4 warms exactly its signed starter before explicit deferred caching then plays extra clips offline',async()=>{
 const {api,caches,fetches,manifestBytes}=mocks();
 await api.queueNeuralPack('mira-1',3);
 const starter=await api.queueNeuralPack('mira-1',4);
 assert.equal(starter.bytes,29*42+manifestBytes[4]['mira-1'].byteLength);
 assert.equal(fetches.filter(path=>path.includes('/v4/')).length,30);
 assert(!fetches.some(path=>path.endsWith('/v4/mira-1/phrase-23.mp4')));
 const first=api.queueNeuralPack('mira-1',4,true);
 assert.equal(first,api.queueNeuralPack('mira-1',4,true));
 const background=await first;
 assert.equal(background.bytes,30*42);
 assert.equal(background.ok,true);
 assert.equal(fetches.filter(path=>path.includes('/v4/')).length,60);
 const before=fetches.length;
 const target=new URL('neural-packs/v4/mira-1/phrase-52.mp4',base);
 const response=await api.neuralCachedResponse(new Request(target,{headers:{Range:'bytes=-2'}}),'mira-1',4);
 assert.equal(response.status,206);
 assert.equal(response.headers.get('content-range'),'bytes 40-41/42');
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes.slice(-2));
 assert.equal((await api.queueNeuralPack('mira-1',4,true)).alreadyCached,true);
 assert.equal(before,fetches.length);
 assert(await caches.has(api.neuralCacheName('mira-1',3)));
});

test('a stalled or corrupt deferred clip does not block or invalidate either verified starter',async()=>{
 let release;
 const held=new Promise(resolve=>{release=resolve});
 let began;
 const begun=new Promise(resolve=>{began=resolve});
 const {api,caches}=mocks({alter:url=>{
   if(url.pathname.endsWith('/v4/mira-1/phrase-23.mp4')){
     began(); return held;
   }
 }});
 assert.equal((await api.queueNeuralPack('mira-1',4)).ok,true);
 const deferred=api.queueNeuralPack('mira-1',4,true);
 await begun;
 const other=await api.queueNeuralPack('mira-2',4);
 assert.equal(other.ok,true);
 release(new Response(bytes.map(b=>255-b),{headers:{'content-type':'video/mp4'}}));
 assert.equal((await deferred).ok,false);
 assert.equal((await api.queueNeuralPack('mira-1',4)).alreadyCached,true);
 assert(await caches.has(api.neuralCacheName('mira-2',4)));
});

test('v4 counts only priority data for the exact 12 MB startup ceiling',()=>{
 const {api}=mocks();
 const v4=manifest('mira-1',4);
 const entries=[...Object.values(v4.assets),...v4.phrases];
 for(const entry of entries.slice(-5))entry.bytes=2_000_000;
 const priority=entries.filter(entry=>!entry.tier).reduce((sum,entry)=>sum+entry.bytes,0);
 const accepted=api.validateNeuralManifest(v4,'mira-1',4,12_000_000-priority);
 assert.equal(accepted.priorityBytes,12_000_000);
 assert(accepted.total>12_000_000);
 assert.throws(()=>api.validateNeuralManifest(v4,'mira-1',4,12_000_001-priority),/startup/);
 v4.phrases[0].tier='background';
 assert.throws(()=>api.validateNeuralManifest(v4,'mira-1',4),/tier/);
});
