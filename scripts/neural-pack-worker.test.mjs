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
function manifest(id){
  return {version:1,portraitId:id,actor:id.startsWith('mira')?'mira':'mark',width:360,height:640,
    assets:Object.fromEntries(['listen','think','greet','smile','empathy','farewell'].map(state=>[state,part(state)])),
    phrases:Array.from({length:20},(_,i)=>({id:'phrase-'+i,text:'Привіт '+i,tags:[],...part('phrase-'+i)}))};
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
  const manifestBytes=Object.fromEntries(ids.map(id=>[id,encoder.encode(JSON.stringify(manifest(id)))]));
  const release={neuralPackHashes:Object.fromEntries(ids.map(id=>[id,hash(manifestBytes[id])]))};
  const fetch=async request=>{
    const url=new URL(typeof request==='string'?request:request.url);
    fetches.push(url.pathname);
    if(alter){const reply=alter(url);if(reply)return reply}
    const [,id,file]=/v1\/([^/]+)\/([^/]+)$/.exec(url.pathname)??[];
    if(file==='manifest.json')return new Response(manifestBytes[id],{headers:{'content-type':'application/json'}});
    return new Response(bytes,{headers:{'content-type':'video/mp4'}});
  };
  const api=runInNewContext(worker+ '\n({neuralRange,queueNeuralPack,neuralCachedResponse,validateNeuralManifest,trimNeuralPackCaches,neuralCacheName})',
    {root:new URL(base),release,absolute:file=>new URL(file,base).href,URL,Request,Response,caches,fetch,AbortSignal,
      Uint8Array,TextDecoder,crypto:webcrypto});
  return {api,caches,fetches,store};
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
  await Promise.all(ids.slice(1).map(api.queueNeuralPack));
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
