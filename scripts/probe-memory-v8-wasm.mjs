import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import make from "../preview/neural/ffmpeg-wasm/runtime/h264-packed-core.mjs";
import {readH264Track} from "../preview/neural/h264-track.mjs";
const core=await make();
const cap=1080*1920*3/2, inCap=524288, input=core._malloc(inCap+64), out=core._malloc(cap);
assert(input&&out);
function readClip(path){
 const buf=readFileSync(path), raw=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
 const ref=execFileSync('ffmpeg',['-v','error','-i',path,'-map','0:v:0','-pix_fmt','yuv420p','-f','framehash','-hash','sha256','-'],{encoding:'utf8'}).split('\n').filter(l=>/^\d+,/.test(l)).map(l=>l.split(',').at(-1).trim());
 return {path,track:readH264Track(raw),ref,sourceSha256:createHash('sha256').update(buf).digest('hex')};
}
const before=process.memoryUsage(),start=performance.now();
for(let cycle=0;cycle<Number(process.env.PROBE_CYCLES??2);cycle++){
 for(const pathArg of process.argv.slice(2)){
  const {path,track,ref,sourceSha256}=readClip(pathArg);
  let frames=0,index=0,flush=false;
  core.HEAPU8.set(track.config.description,input);
  assert.equal(core._clip_begin(input,track.config.description.length),0,'clip_begin');
  while(true){
   const code=core._clip_receive();
   if(code===0){
    assert.equal(core._clip_width(),1080);assert.equal(core._clip_height(),1920);
    assert.equal(core._clip_copy_i420(out,cap),0,'packed copy');
    const hash=createHash('sha256').update(core.HEAPU8.subarray(out,out+cap)).digest('hex');
    assert.equal(hash,ref[frames],path+' frame '+frames);
    frames++;continue;
   }
   if(code===2)break;
   assert.equal(code,1,'receive');
   if(index===track.frames.length){assert(!flush);assert.equal(core._clip_flush(),0);flush=true;continue;}
   const item=track.frames[index++];assert(item.data.length<=inCap);
   core.HEAPU8.set(item.data,input);core.HEAPU8.fill(0,input+item.data.length,input+item.data.length+64);
   assert.equal(core._clip_send(input,item.data.length,item.timestamp),0,'send');
  }
  assert.equal(frames,ref.length);core._clip_close();
  console.log(JSON.stringify({cycle,path,sourceSha256,frames,heap:core.HEAPU8.byteLength,rss:process.memoryUsage().rss}));
 }
}
core._free(input);core._free(out);console.log(JSON.stringify({durationMs:performance.now()-start,before,after:process.memoryUsage(),heap:core.HEAPU8.byteLength}));
