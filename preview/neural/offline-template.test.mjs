import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const template=await readFile(new URL('./offline-template.js',import.meta.url),'utf8');
const files=['index.html','preview.css','preview.js','h264-packed-core.wasm','portraits/mira-1.webp','photos-v2/cup.webp'];

function fixture(path){
 const listeners={};
 const known=new Map(),adds=[],requests=[];
 const cache={
  addAll(rows){adds.push(...rows.map(r=>r.url));},
  match(url){return known.get(url);},
  put(url,response){known.set(url,response);return Promise.resolve();},
 };
 const location=new URL('https://game.example/'+path+'/offline.js');
 const fetch=async request=>{
  requests.push(request.url);return new Response('asset');
 };
 const self={addEventListener:(name,fn)=>{listeners[name]=fn;},skipWaiting(){}};
 vm.runInNewContext(template.replace('__BUILD__','test').replace('__SHELL__',JSON.stringify(files)),{
  URL,Request,Response,caches:{open:async()=>cache},location,fetch,self,
 });
 return {
  adds,requests,
  async install(){let work;listeners.install({waitUntil(p){work=p;}});await work;},
  async request(file,options){
   let result,done;
   listeners.fetch({request:new Request(new URL(file,location),options),respondWith(p){result=p;},waitUntil(p){done=p;}});
   const response=await result;
   await done;
   return response;
  },
 };
}
test('Video installs only the core and posters; a photo extra is fetched and saved on first use',async()=>{
 const app=fixture('video-mode');
 await app.install();
 assert.deepEqual(app.adds,files.slice(0,-1).map(x=>'https://game.example/video-mode/'+x));
 const path='photos-v2/cup.webp';
 assert.ok(await app.request(path));
 assert.ok(await app.request(path));
 assert.deepEqual(app.requests,['https://game.example/video-mode/'+path]);
 assert.equal(await app.request(path,{headers:{range:'bytes=0-10'}}),undefined);
});
test('Standalone Preview keeps the existing full offline shell',async()=>{
 const app=fixture('preview/neural');
 await app.install();
 assert.deepEqual(app.adds,files.map(x=>'https://game.example/preview/neural/'+x));
});
