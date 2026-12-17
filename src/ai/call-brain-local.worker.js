import {Wllama} from '@wllama/wllama';
import {AutoModelForCausalLM,AutoTokenizer,InterruptableStoppingCriteria,StoppingCriteria,env} from '@huggingface/transformers';
import {CALL_BRAIN_BACKENDS,completeGemmaReply,formatGemmaTurns} from './call-brain-model.mjs';

let engine,active,loading=false;
const sameOriginBase=input=>{
  const base=new URL(input);
  if(base.origin!==self.location.origin||!['https:','http:'].includes(base.protocol)||
    base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/'))throw Error('Invalid model scope');
  return base;
};
async function load(input,kind){
  if(engine||loading||!Object.hasOwn(CALL_BRAIN_BACKENDS,kind))return;
  loading=true;
  try{
    const base=sameOriginBase(input),modelInfo=CALL_BRAIN_BACKENDS[kind];
    const weightsCache=await caches.open('tykho-brain:'+base.pathname+':'+modelInfo.id);
    const fileUrl=file=>new URL(modelInfo.prefix+modelInfo.model+'/'+file,base).href;
    if(kind==='wasm'){
      const file=Object.keys(modelInfo.files)[0];
      const cached=await weightsCache.match(fileUrl(file));
      if(!cached?.ok)throw Error('Local GGUF missing');
      const blob=await cached.blob();
      if(blob.size!==modelInfo.files[file])throw Error('Incomplete local GGUF');
      // Explicit local binaries and a File path work without OPFS or
      // SharedArrayBuffer, including the tested WebKit compatibility build.
      const options={cacheManager:Object.freeze({}), suppressNativeLog:true};
      const runner=new Wllama({default:new URL('brain-runtime/wllama.wasm',base).href},options);
      runner.setCompat({wasm:new URL('brain-runtime/wllama-compat.wasm',base).href});
      await runner.loadModel([new File([blob],file)],{n_ctx:768,n_threads:1,n_gpu_layers:0,n_parallel:1});
      engine={runner,device:'wasm'};
    }else{
      // All assets resolve to this release's virtual same-origin cached routes.
      // The generation worker has no route to a hostname for model or prompts.
      env.allowRemoteModels=false;
      env.allowLocalModels=true;
      env.useBrowserCache=false;
      env.localModelPath=new URL(modelInfo.prefix,base).pathname;
      // v4 uses cache/metadata discovery before choosing a tokenizer. Read the
      // service worker's exact versioned cache without probing the model host.
      const files=new Set(Object.keys(modelInfo.files).map(fileUrl));
      const keyOf=key=>new URL(typeof key==='string'?key:key.url??key.href,base).href;
      env.useCustomCache=true;
      env.customCache={
        async match(key){const url=keyOf(key);return files.has(url)?weightsCache.match(url):undefined},
        async put(){ /* only the service worker publishes weights */ },
      };
      const ortPath=ext=>new URL('brain-runtime/ort-wasm-simd-threaded.asyncify.'+ext,base).href;
      env.backends.onnx.wasm.wasmPaths={mjs:ortPath('mjs'),wasm:ortPath('wasm')};
      env.fetch=(input,options)=>{
        const url=keyOf(input);
        if(!files.has(url)&&url!==ortPath('mjs')&&url!==ortPath('wasm'))return Promise.resolve(new Response(null,{status:404}));
        return fetch(url,{...options,credentials:'omit',redirect:'error'});
      };
      env.backends.onnx.wasm.numThreads=1;
      env.backends.onnx.wasm.proxy=false;
      if(env.backends.onnx.webgpu)env.backends.onnx.webgpu.powerPreference='low-power';
      const local=modelInfo.model;
      const tokenizer=await AutoTokenizer.from_pretrained(local,{local_files_only:true});
      const model=await AutoModelForCausalLM.from_pretrained(local,{device:'webgpu',dtype:modelInfo.dtype,local_files_only:true});
      // Probe a real token before ready: WebGPU can fail after graph creation.
      try{
        const probe=tokenizer('<bos><start_of_turn>user\nПривіт!<end_of_turn>\n<start_of_turn>model\n',{add_special_tokens:false});
        await model.generate({...probe,max_new_tokens:1,do_sample:false});
      }catch(error){try{await model.dispose()}catch{} throw error}
      engine={tokenizer,model,device:'webgpu'};
    }
    self.postMessage({type:'ready',device:kind});
  }catch{self.postMessage({type:'load-error'});}
  finally{loading=false;}
}
class ReplyBoundary extends StoppingCriteria{
  constructor(tokenizer,context,started,budget){
    super();
    Object.assign(this,{tokenizer,context,started,budget,first:0,last:0,tokens:0,reply:null});
  }
  _call(sequences){
    const now=performance.now();
    const generated=sequences[0].slice(this.context);
    this.tokens=generated.length;
    this.last=now;
    if(generated.length&&!this.first)this.first=now;
    if(generated.length>=5){
      const text=this.tokenizer.decode(generated,{skip_special_tokens:true});
      const sentence=completeGemmaReply(text,{minimumChars:18});
      if(sentence)this.reply=sentence;
      // Do not wait for a long second sentence once a full short reply exists.
      if(sentence&&sentence.length>=32)return [true];
    }
    return [now-this.started>=this.budget];
  }
}
async function generateWasm(runner,prompt,budget,turn){
  const started=performance.now(),aborter=new AbortController();
  turn.aborter=aborter;
  let first=0,last=0,text='',chunks=0,timings=null;
  const timer=setTimeout(()=>aborter.abort(),budget);
  try{
    const stream=await runner.createCompletion({
      prompt,stream:true,max_tokens:72,temperature:0,seed:44,cache_prompt:true,timings_per_token:true,
      abortSignal:aborter.signal,
    });
    for await(const part of stream){
      if(part.timings)timings=part.timings;
      const delta=part.choices?.[0]?.text;
      if(delta){last=performance.now();first||=last;text+=delta;chunks++}
      const complete=completeGemmaReply(text);
      if(turn.cancelled||(complete&&complete.length>=32))break;
    }
  }catch(error){if(!aborter.signal.aborted)throw error}
  finally{clearTimeout(timer);}
  return {text:completeGemmaReply(text),metrics:{
    device:'wasm',ttft:first?Math.round(first-started):null,
    tps:timings?.predicted_per_second??(last>first?(chunks-1)*1000/(last-first):null),
    tokens:timings?.predicted_n??chunks,
  }};
}
async function generate(job,messages,budgetMs){
  if(!engine||active){self.postMessage({type:'error',job});return}
  const stop=new InterruptableStoppingCriteria(),turn={job,stop,cancelled:false};
  active=turn;
  try{
    const {tokenizer,model,device,runner}=engine;
    const prompt=formatGemmaTurns(messages);
    if(!prompt)throw Error('Invalid conversation');
    const budget=Math.max(300,Math.min(15_000,budgetMs||3600));
    if(runner){
      const response=await generateWasm(runner,prompt,budget,turn);
      self.postMessage({type:'done',job,...(turn.cancelled?{text:null}:response)});
      return;
    }
    const inputs=tokenizer(prompt,{add_special_tokens:false});
    const started=performance.now(),context=inputs.input_ids.dims.at(-1);
    const boundary=new ReplyBoundary(tokenizer,context,started,budget);
    const output=await model.generate({...inputs,max_new_tokens:72,do_sample:false,stopping_criteria:[stop,boundary]});
    if(turn.cancelled){self.postMessage({type:'done',job,text:null});return}
    const generated=output.tolist()[0].slice(context);
    const tokenText=tokenizer.decode(generated,{skip_special_tokens:true});
    const text=completeGemmaReply(tokenText)??boundary.reply;
    const ttft=boundary.first?Math.round(boundary.first-started):null;
    const tps=boundary.last>boundary.first&&boundary.tokens>1?(boundary.tokens-1)*1000/(boundary.last-boundary.first):null;
    self.postMessage({type:'done',job,text,metrics:{device,ttft,tps,tokens:boundary.tokens}});
  }catch{self.postMessage({type:'error',job});}
  finally{active=null;}
}

self.onmessage=({data})=>{
  if(data?.type==='load')void load(data.base,data.kind);
  else if(data?.type==='generate'&&Number.isSafeInteger(data.job))void generate(data.job,data.messages,data.budgetMs);
  else if(data?.type==='cancel'&&active?.job===data.job){active.cancelled=true;active.stop.interrupt();active.aborter?.abort();}
};
