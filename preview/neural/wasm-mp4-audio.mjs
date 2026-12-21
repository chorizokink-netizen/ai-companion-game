import {readCompactAac} from './compact-aac.mjs';

const MAX_PACKET=16384, PADDING=64;

// Pure AAC packet decode shares the bounded linear memory of the local video
// codec. The caller owns exactly one PCM buffer and never retains packet data.
export function createWasmAacDecoder(openCore){
 let closed=false;
 async function decode(raw,context,{signal}={}){
  if(closed||signal?.aborted)throw signal?.reason??Error('AAC decoder closed');
  const track=readCompactAac(raw),c=track.config;
  const core=await openCore();
  if(closed||signal?.aborted)throw signal?.reason??Error('AAC decoder closed');
  if(typeof core._aac_begin!=='function')throw Error('Software AAC unavailable');
  const input=core._malloc(MAX_PACKET+PADDING);
  if(!input)throw Error('AAC scratch buffer unavailable');
  let buffer=null,written=0,trim=track.trimSamples;
  try{
   core.HEAPU8.set(c.description,input);
   if(core._aac_begin(input,c.description.length)!==0)throw Error('Software AAC initialization failed');
   function drain(){
    for(;;){
     const result=core._aac_receive();
     if(result===1||result===2)return result;
     if(result!==0)throw Error('Software AAC receive '+result);
     const channels=core._aac_channels(),rate=core._aac_rate(),n=core._aac_samples();
     if(channels!==c.numberOfChannels||rate!==c.sampleRate)throw Error('Software AAC format changed');
     buffer??=context.createBuffer(channels,track.sampleCount,rate);
     const skip=Math.min(trim,n),take=Math.min(n-skip,track.sampleCount-written);
     trim-=skip;
     if(take<=0)continue;
     const heap=core.HEAPU8;
     for(let i=0;i<channels;i++){
      const offset=core._aac_pcm(i);
      if(!offset||offset%4||offset+4*n>heap.byteLength)throw Error('PCM outside WASM arena');
      const view=new Float32Array(heap.buffer,offset+4*skip,take);
      buffer.copyToChannel(view,i,written);
     }
     written+=take;
    }
   }
   for(const p of track.packets){
    if(signal?.aborted)throw signal.reason;
    if(p.data.length>MAX_PACKET)throw Error('Software AAC packet too large');
    core.HEAPU8.set(p.data,input);
    core.HEAPU8.fill(0,input+p.data.length,input+p.data.length+PADDING);
    if(core._aac_send(input,p.data.length)!==0)throw Error('Software AAC send failed');
    drain();
   }
   if(core._aac_flush()!==0||drain()!==2||written<1||Math.abs(track.sampleCount-written)>1024)
    throw Error('Software AAC incomplete');
   return {buffer,duration:written/c.sampleRate,software:true};
  }finally{core._aac_close();core._free(input);}
 }
 return {decode,close(){closed=true;}};
}
