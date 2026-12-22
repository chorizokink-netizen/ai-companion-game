import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
const root='https://example.test/ai-companion-game/';
const release={id:'test',manifestUrl:'models/manifest.json',voiceId:'voice-test',voiceAssets:{'voice/test.onnx':'hash'},
  callPosters:{'posters/mira-sweater-low-ponytail.webp':'posters/mira-sweater-low-ponytail.webp?v=test'},
  modelHashes:{'avatars/mira.glb?v=abc':'abc'},buildAssets:['assets/main-X.js'],enabledCompanionIds:['mira']};

function fixture({network=()=>{throw Error('Unexpected network request')}}={}){
  const handlers=new Map(),storage=new Map(),requests=[];
  const key=request=>typeof request==='string'?request:request.url;
  const cache={match:async req=>storage.get(key(req))?.clone(),
    put:async (req,value)=>{storage.set(key(req),value)},delete:async req=>storage.delete(key(req))};
  runInNewContext(source.replace('/* RELEASE */ null',JSON.stringify(release)),{
    URL,Response,caches:{open:async()=>cache},
    self:{location:{href:root+'sw.js'},addEventListener:(type,fn)=>handlers.set(type,fn)},
    fetch:(request,options)=>{requests.push([request.url,options]);return network(request,options)}
  });
  return {requests,storage,message(data){
    let done;
    handlers.get('message')({data,waitUntil:p=>{done=p}});
    return done;
  },get(path,mode='cors'){
    const request={url:root+path,method:'GET',mode,headers:new Headers()};
    let response,done;
    handlers.get('fetch')({request,respondWith:p=>{response=p},waitUntil:p=>{done=p}});
    return {response,done};
  }};
}
test('returning call reads the poster shell, GLB and background without network',async()=>{
  const {storage,get,requests}=fixture();
  const files=[['','navigate'],['avatars/mira.glb?v=abc'],['models/call-background.webp']];
  for(const [path,mode] of files){
    storage.set(root+path,new Response('cached:'+path));
    const {response,done}=get(path,mode);
    assert.equal(await (await response).text(),'cached:'+path);
    await done;
  }
  assert.equal(requests.length,0);
  assert.equal(get('api/turn').response,undefined);
});
test('cached release JS does not wait for revalidation, and only valid JS refreshes it',async()=>{
  let finish;
  const {storage,get,requests}=fixture({network:()=>new Promise(resolve=>{finish=resolve})});
  const path='assets/main-X.js';
  storage.set(root+path,new Response('cached'));
  const {response,done}=get(path);
  assert.equal(await (await response).text(),'cached');
  assert.equal(requests[0][1].cache,'no-cache');
  finish(new Response('refreshed',{headers:{'content-type':'text/javascript'}}));
  await done;
  assert.equal(await storage.get(root+path).text(),'refreshed');
});
test('offline refresh keeps cached JS usable',async()=>{
  const {storage,get}=fixture({network:async()=>{throw Error('offline')}});
  const path='assets/main-X.js';
  storage.set(root+path,new Response('cached'));
  const {response,done}=get(path);
  assert.equal(await (await response).text(),'cached');
  await done;
});

test('only requested versioned wardrobe art is cached and works offline',async()=>{
  const {storage,get,requests}=fixture({network:()=>new Response('webp',{headers:{'content-type':'image/webp'}})});
  const path='posters/mira-sweater-low-ponytail.webp?v=test';
  assert.equal(get(path.replace('v=test','v=old')).response,undefined);
  assert.equal(get('posters/other.webp?v=test').response,undefined);
  const first=get(path);
  assert.equal(await (await first.response).text(),'webp');
  await first.done;
  assert.ok(storage.has(root+path));
  const cached=get(path);
  assert.equal(await (await cached.response).text(),'webp');
  await cached.done;
  assert.equal(requests.length,1);
});

test('voice assets are cached lazily and can be served without the network',async()=>{
  let online=true;
  const {get,requests}=fixture({network:()=>{
    if(!online)throw Error('offline');
    return new Response('weight bytes',{headers:{'content-type':'application/octet-stream'}});
  }});
  const first=get('voice/test.onnx');
  assert.equal(await (await first.response).text(),'weight bytes');
  await first.done;
  online=false;
  const later=get('voice/test.onnx');
  assert.equal(await (await later.response).text(),'weight bytes');
  await later.done;
  assert.equal(requests.length,1);
  assert.equal(get('voice/not-in-release.onnx').response,undefined);
});

test('an uncached offline voice asset fails without a rejected fetch event or cache entry',async()=>{
  const {storage,get}=fixture({network:async()=>{throw Error('offline')}});
  const path='voice/test.onnx';
  const {response,done}=get(path);
  assert.equal((await response).status,503);
  await done;
  assert.equal(storage.has(root+path),false);
});

test('stale Marko selection is not saved or warmed by the Mira-only worker',async()=>{
  const {storage,message,requests}=fixture();
  const key=root+'.pwa-saved-avatar';
  storage.set(key,new Response(JSON.stringify({gender:'male'})));
  for(const avatar of [{gender:'male'},{id:'marko-2'},{portrait:'marko-3'}]){
    await message({type:'TYKHO_AVATAR',avatar});
    assert.equal(storage.has(key),false);
  }
  assert.equal(requests.length,0);
  await message({type:'TYKHO_AVATAR',avatar:{gender:'female'},warm:false});
  assert.deepEqual(await storage.get(key).json(),{gender:'female'});
});
