import * as ort from 'onnxruntime-web';

const advance=35840, margin=10240, stride=320, frameCenter=199;
let rec, labels, blank, blocks=[], n=0, core=0, ids=[], streaming=false;
function samples(left,right){
  const audio=new Float32Array(right-left);
  let offset=0;
  for(const block of blocks){
    const l=Math.max(0,left-offset),r=Math.min(block.length,right-offset);
    if(l<r)audio.set(block.subarray(l,r),offset+l-left);
    offset+=block.length;
    if(offset>=right)break;
  }
  return audio;
}
function asText(path){
  let out='', previous=blank;
  for(const id of path){
    if(id!==blank && id!==previous){
      const token=labels[id]??'';
      if(token==='|')out+=' ';
      else if(!token.startsWith('<')&&!token.startsWith('['))out+=token;
    }
    previous=id;
  }
  return out.trim();
}
async function decode(left,right,centerStart,centerEnd){
  const audio=samples(left,right);
  if(audio.length<400)return [];
  let mean=0, variance=0;
  for(const x of audio)mean+=x;
  mean/=audio.length;
  for(const x of audio)variance+=(x-mean)**2;
  const scale=1/Math.sqrt(variance/audio.length+1e-7);
  for(let i=0;i<audio.length;i++)audio[i]=(audio[i]-mean)*scale;
  const feed={input_values:new ort.Tensor('float32',audio,[1,audio.length])};
  if(rec.inputNames.includes('attention_mask'))
    feed.attention_mask=new ort.Tensor('int64',new BigInt64Array(audio.length).fill(1n),[1,audio.length]);
  const result=await rec.run(feed);
  const logits=result.logits??result[rec.outputNames[0]];
  const [,frames,width]=logits.dims;
  const selected=[];
  for(let f=0;f<frames;f++){
    const at=left+f*stride+frameCenter;
    if(at<centerStart||at>=centerEnd)continue;
    let best=0;
    for(let i=1;i<width;i++)if(logits.data[f*width+i]>logits.data[f*width+best])best=i;
    selected.push(best);
  }
  return selected;
}
self.onmessage=async({data:m})=>{
  try{
    if(m.action==='init'){
      ort.env.wasm.wasmPaths=location.origin+'/q4wasm/';
      ort.env.wasm.numThreads=m.cpuThreads;
      ort.env.wasm.proxy=false;
      streaming=m.windowed;
      const response=await fetch('/asset/vocab.json');
      if(!response.ok)throw Error('Missing vocabulary');
      const vocab=await response.json();
      labels=Object.fromEntries(Object.entries(vocab).map(([k,v])=>[v,k]));
      blank=vocab['[PAD]'];
      if(blank===undefined)throw Error('Missing CTC blank');
      rec=await ort.InferenceSession.create('/asset/model_int8.onnx',{executionProviders:['wasm'],graphOptimizationLevel:'all'});
      postMessage({event:'load'});
    }else if(m.action==='create'||m.action==='remove'){
      blocks=[];n=0;core=0;ids=[];
    }else if(m.action==='chunk'){
      blocks.push(m.samples);n+=m.samples.length;
      if(streaming&&n>=core+advance+margin){
        ids.push(...await decode(Math.max(0,core-margin),core+advance+margin,core,core+advance));
        core+=advance;
      }
      postMessage({event:'partialresult',result:{partial:asText(ids)}});
    }else if(m.action==='final'){
      ids.push(...await decode(Math.max(0,core-margin),n,core,n));
      postMessage({event:'result',result:{text:asText(ids)}});
    }
  }catch(e){postMessage({event:'error',error:e.message??String(e)});}
};
