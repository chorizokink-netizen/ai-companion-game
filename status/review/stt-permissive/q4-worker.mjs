import {fromUrls} from 'parakeet.js';
import * as ort from 'onnxruntime-web';

let model, state, chunks=[], sampleCount=0, streaming, partial='';
function concatenate(blocks,size){
  const audio=new Float32Array(size);
  let i=0;
  for(const block of blocks){audio.set(block,i);i+=block.length;}
  return audio;
}
async function decodeChunk(){
  if(!sampleCount)return;
  // Do not pad these windows with unseen future audio.
  const x=concatenate(chunks,sampleCount);
  chunks=[];sampleCount=0;
  partial=(await state.processChunk(x)).text;
}
self.onmessage=async({data:m})=>{
  try{
    if(m.action==='init'){
      ort.env.wasm.wasmPaths=location.origin+'/q4wasm/';
      streaming=m.windowed;
      const asset=name=>location.origin+'/asset/'+name;
      model=await fromUrls({
        encoderUrl:asset(m.kind==='redux'?'encoder-model.w2a8.onnx':'encoder-model.int8.onnx'), decoderUrl:asset('decoder_joint-model.int8.onnx'),
        tokenizerUrl:asset('vocab.txt'), preprocessorUrl:asset('nemo128-f32.onnx'),
        preprocessorBackend:'onnx',backend:'wasm', cpuThreads:m.cpuThreads, nMels:128,subsampling:8,
      });
      postMessage({event:'load'});
    }else if(m.action==='create'||m.action==='remove'){
      chunks=[];sampleCount=0;partial='';
      state=m.action==='create'&&streaming?model.createStreamingTranscriber({returnTimestamps:true}):null;
    }else if(m.action==='chunk'){
      chunks.push(m.samples);sampleCount+=m.samples.length;
      if(streaming&&sampleCount>=38400)await decodeChunk();
      postMessage({event:'partialresult',result:{partial}});
    }else if(m.action==='final'){
      let text;
      if(streaming){
        await decodeChunk(); text=state.finalize().text;
      } else {
        const out=await model.transcribe(concatenate(chunks,sampleCount),16000,{returnTimestamps:true});
        text=out.words.map(word=>word.text).join(' ');
      }
      postMessage({event:'result',result:{text}});
    }
  }catch(e){postMessage({event:'error',error:e.message??String(e)});}
};
