import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readH264Track} from '../../../preview/neural/h264-track.mjs';
const base=pathToFileURL(resolve(process.argv[2]??'dist/video-mode')+sep);
const {default:make}=await import(new URL('h264-packed-core.mjs',base));
const wasmBinary=await readFile(new URL('h264-packed-core.wasm',base)),core=await make({wasmBinary});
const input=core._malloc(524288+64),output=core._malloc(1280*1280*3/2);
assert.ok(input&&output);
const results=[];
for(const width of [540,720]){
 const height=width===540?960:1280;
 const tier=(await readdir(base)).find(x=>x.startsWith(`media-mobile-${width}-`));
 let count=0;
 for(const portrait of ['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']){
  const dir=new URL(`${tier}/neural-packs/v4/${portrait}/`,base);
  const names=(await readdir(dir)).filter(n=>n.endsWith('.mp4'));
  for(const name of names){
   const file=new URL(name,dir),raw=await readFile(file), track=readH264Track(Uint8Array.from(raw).buffer);
   core.HEAPU8.set(track.config.description,input);assert.equal(core._clip_begin(input,track.config.description.length),0,file.pathname);
   for(const packet of track.frames){
    core.HEAPU8.set(packet.data,input);core.HEAPU8.fill(0,input+packet.data.length,input+packet.data.length+64);
    assert.equal(core._clip_send(input,packet.data.length,packet.timestamp),0,file.pathname);
    const received=core._clip_receive();
    if(received===1)continue;
    assert.equal(received,0,file.pathname);break;
   }
   assert.equal(core._clip_width(),width,file.pathname);assert.equal(core._clip_height(),height,file.pathname);
   assert.equal(core._clip_copy_i420(output,1280*1280*3/2),0,file.pathname);
   core._clip_close();count++;
  }
 }
 assert.equal(count,354);
 results.push({width,height,count,heap:core.HEAPU8.byteLength});
}
core._free(input);core._free(output);
console.log(JSON.stringify(results));
