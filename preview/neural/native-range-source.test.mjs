import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createNativeRangeSource,verifiedVideoCache} from './native-range-source.mjs';
import {createClipWindow} from './clip-window.mjs';
const base='https://game.example/preview/';
function memoryCache(){
 const rows=new Map();
 return {rows,apis:{async open(){return {async put(k,r){rows.set(k,r)},async match(k){return rows.get(k)?.clone()},async delete(k){return rows.delete(k)}}}}};
}
test('native range leases keep at most two short-lived verified sources and evict after detaching',async()=>{
 const {rows,apis}=memoryCache();let i=0;
 const source=createNativeRangeSource({base,caches:apis,workers:{controller:{postMessage(msg,[port]){port.postMessage(msg);port.close();}}},register:async()=>{},makeId:()=>String(++i),createObjectURL:()=>{throw Error('unexpected blob')}});
 const w=createClipWindow({fetchBytes:async()=>new Uint8Array([0,1,2,3]).buffer,prepareNative:source,keep:m=>m.id==='listen'});
 const a=await w.acquire({id:'listen',url:'listen'},{native:true});
 const b=await w.acquire({id:'think',url:'think'},{native:true});
 assert.equal(rows.size,2);assert.match(a.url,/__verified-v8-video\/1\.mp4$/);
 await assert.rejects(w.acquire({id:'smile',url:'smile'},{native:true}),/Both clip slots/);
 b.release();assert.equal(rows.size,1);a.release();w.close();assert.equal(rows.size,0);
});
test('service worker serves original bytes, exact single range, and never fetches missing verified resource',async()=>{
 const {rows,apis}=memoryCache();const funcs={};let requests=0;
 const key=base+'__verified-v8-video/abcdef.mp4';
 rows.set(key,new Response(new Uint8Array([0,1,2,3,4,5])));
 const src=(await readFile(new URL('./offline-template.js',import.meta.url),'utf8')).replace('__BUILD__','test').replace('__SHELL__','[]');
 vm.runInNewContext(src,{URL,location:{href:base+'offline.js'},Response,caches:apis,self:{addEventListener:(k,fn)=>funcs[k]=fn},fetch(){requests++;throw Error('unexpected fetch')}});
 async function request(url,range){
  let pending;funcs.fetch({request:new Request(url,{headers:range?{range}:{}}),respondWith:v=>pending=v});
  return pending;
 }
 for(const [range,status,bytes] of [[undefined,200,[0,1,2,3,4,5]],['bytes=2-4',206,[2,3,4]],['bytes=-2',206,[4,5]],['bytes=4-',206,[4,5]],['bytes=9-15',416,[]]]){
  const r=await request(key,range);assert.equal(r.status,status);assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],bytes);
 }
 assert.equal((await request(base+'__verified-v8-video/deadbeef.mp4')).status,404);assert.equal(requests,0);
 assert.equal(verifiedVideoCache(base),'tykho-preview:verified-native-v8:/preview/');
});
