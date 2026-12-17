/* Benchmark-only adapter; the runtime and weights are supplied separately. */
let model, data=[], n=0, windowed=false, core=0, words=[];
const advance=2.24*16000, margin=.64*16000;
function samples(left,right){
  const result=new Float32Array(right-left);
  let offset=0;
  for(const block of data){
    const l=Math.max(0,left-offset),r=Math.min(block.length,right-offset);
    if(l<r)result.set(block.subarray(l,r),offset+l-left);
    offset+=block.length;
    if(offset>=right)break;
  }
  return result;
}
function decode(left,right){
  const s=model.createStream();
  try{s.acceptWaveform(16000,samples(left,right));model.decode(s);return model.getResult(s);}
  finally{s.free();}
}
function segment(end, last){
  const left=Math.max(0,core-margin),right=last?n:end+margin;
  const r=decode(left,right);
  if(!Array.isArray(r.tokens)||!Array.isArray(r.timestamps)||r.tokens.length!==r.timestamps.length)
    throw Error('TDT word timing unavailable');
  const spans=[];
  for(const [i,t] of r.tokens.entries()){
    if(!t.trim())continue;
    const token=t.replace(/^\s+|^▁/u,'');
    if(!spans.length||/^\s|^▁/u.test(t))spans.push({word:token,start:left+r.timestamps[i]*16000});
    else spans.at(-1).word+=token;
  }
  for(const row of spans){
    if(row.start<core || (!last && row.start>=end))continue;
    words.push(row.word);
  }
  core=end;
}
function initWasm(){
  return new Promise((ok,fail)=>{
    self.Module={onRuntimeInitialized:ok, onAbort:e=>fail(Error(String(e)))};
    importScripts('/sherpa-runtime.js','/sherpa-api.js');
  });
}
async function initialize(kind, paths){
  await initWasm();
  const M=self.Module;
  for(const name of paths){
    const res=await fetch('/asset/'+name);
    if(!res.ok)throw Error('Missing model component '+name);
    const bytes=new Uint8Array(await res.arrayBuffer());
    M.FS_createDataFile('/',name,bytes,true,false,true);
  }
  const opts={tokens:'/tokens.txt',numThreads:1};
  if(kind==='parakeet'){
    opts.modelType='nemo_transducer';
    opts.transducer={encoder:'/encoder.int8.onnx',decoder:'/decoder.int8.onnx',joiner:'/joiner.int8.onnx'};
  } else if(kind==='omni')opts.omnilingual={model:'/model.int8.onnx'};
  else if(kind==='geode'){
    opts.tokens='/turbo-tokens.txt';
    opts.whisper={encoder:'/turbo-encoder.int8.onnx',decoder:'/turbo-decoder.int8.onnx',language:'uk',task:'transcribe',tailPaddings:-1};
  }else opts.nemoCtc={model:kind==='fastconformer'?'/model.onnx':'/model.int8.onnx'};
  model=new OfflineRecognizer({featConfig:{sampleRate:16000,featureDim:kind==='parakeet'?128:80},modelConfig:opts,decodingMethod:'greedy_search'},M);
  if(!model.handle)throw Error('Sherpa recognizer initialization failed');
  for(const name of paths)M.FS_unlink('/'+name);
}
self.onmessage=async({data:m})=>{
  try{
    if(m.action==='init'){
      await initialize(m.kind,m.paths);
      windowed=m.windowed;
      postMessage({event:'load'});
    }else if(m.action==='create'||m.action==='remove'){
      data=[];n=0;core=0;words=[];
    }else if(m.action==='chunk'){
      data.push(m.samples);n+=m.samples.length;
      if(windowed && n>=core+advance+margin)segment(core+advance,false);
      postMessage({event:'partialresult',result:{partial:words.join(' ')}});
    }else if(m.action==='final'){
      if(windowed&&core<n)segment(n,true);
      postMessage({event:'result',result:{text:windowed?words.join(' '):decode(0,n).text}});

    }
  }catch(e){postMessage({event:'error',error:e.message??String(e)});}
};
