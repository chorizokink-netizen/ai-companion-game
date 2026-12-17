import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {createReadStream, statSync} from 'node:fs';
import {readFile, writeFile, rename} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {createRequire} from 'node:module';
import {webkit, devices} from '@playwright/test';

const [fixture, voskRoot, vadPath, which, output] = process.argv.slice(2);
const variants=['nano','small','big','lgraph','parakeet','omni','citrinet','fastconformer','geode','parakeet-window','parakeet-q4','parakeet-q4-window','xlsr','xlsr-window','redux','redux-window'];
if(!output || !variants.includes(which))
  throw Error('vosk-replay.mjs FIXTURE ENGINE_ASSETS SILERO_ONNX VARIANT OUTPUT');
const sherpa=variants.indexOf(which)>=4;
const xlsr=which.startsWith('xlsr');
const q4=which.includes('-q4')||xlsr||which.startsWith('redux');
const cpuThreads=Number(process.env.STT_ORT_THREADS??4);
if(![1,2,4].includes(cpuThreads))throw Error('Use 1, 2 or 4 ORT threads');
const windowed=which.endsWith('-window');
const canonical=windowed?which.slice(0,-7):which;
const models = sherpa ? {
  xlsr:['model_int8.onnx','vocab.json'],
  redux:['encoder-model.w2a8.onnx','decoder_joint-model.int8.onnx','nemo128-f32.onnx','vocab.txt'],
  'parakeet-q4':['encoder-model.int8.onnx','decoder_joint-model.int8.onnx','nemo128-f32.onnx','vocab.txt'],
  parakeet:['encoder.int8.onnx','decoder.int8.onnx','joiner.int8.onnx','tokens.txt'],
  omni:['model.int8.onnx','tokens.txt'],citrinet:['model.int8.onnx','tokens.txt'],
  fastconformer:['model.onnx','tokens.txt'],
  geode:['turbo-encoder.int8.onnx','turbo-decoder.int8.onnx','turbo-tokens.txt'],
}[canonical]:[];
const manifest = JSON.parse(await readFile(new URL('../stt/corpus.json', import.meta.url))).entries;
if(manifest.length!==20)throw Error('Incorrect corpus size');
const sha = value => createHash('sha256').update(value).digest('hex');
const routes = new Map(), files = new Map();
for (const [i, row] of manifest.entries()) {
  const x = await readFile(join(fixture, row.wav));
  if (sha(x) !== row.testWavSha256) throw Error('Wrong recording: ' + row.id);
  routes.set('/wav/'+i, [x, 'audio/wav']);
}
let modelBytes;
if(sherpa){
  if(q4){
    files.set('/q4-worker.js',[join(voskRoot,xlsr?'xlsr-worker.bundle.mjs':'q4-worker.bundle.mjs'),'text/javascript']);
    const ortDir=join(voskRoot,'node_modules/onnxruntime-web/dist');
    for(const n of ['ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])
      files.set('/q4wasm/'+n,[join(ortDir,n),n.endsWith('.mjs')?'text/javascript':'application/wasm']);
  }else{
  const readRuntime=async(name,digest)=>{
    const b=await readFile(join(voskRoot,name));
    if(sha(b)!==digest)throw Error('Unexpected Sherpa runtime '+name);
    return b;
  };
  const n='sherpa-onnx-wasm-main-asr-small';
  const glue=(await readRuntime(n+'.js','81d0c0b69475597ecfedc2e57ac4706a81a764892c5ced78d22df9dabe066df4')).toString('utf8');
  // Drop only the English demo's data preloader. Keep the WASM runtime unchanged.
  const start=glue.indexOf('var moduleOverrides=');
  if(start<1)throw Error('Missing Emscripten runtime');
  routes.set('/sherpa-runtime.js',['var Module=self.Module;'+glue.slice(start),'text/javascript']);
  routes.set('/'+n+'.wasm',[await readRuntime(n+'.wasm','907845245be65897580efd03d2a1fe7dfea495c617d18fc08a1f605bd5956d31'),'application/wasm']);
  routes.set('/sherpa-api.js',[await readRuntime('sherpa-onnx-asr.js','d51ae8e8b756ee5e53423ffada0c9702973f154f561aca7984fe0b12f4060178'),'text/javascript']);
  routes.set('/sherpa-worker.js',[await readFile(new URL('./sherpa-worker.js',import.meta.url)),'text/javascript']);
  }
  routes.set('/', ['<!doctype html><meta charset="utf-8">', 'text/html']);
  if(!process.env.STT_MODEL_DIR)throw Error('Set STT_MODEL_DIR');
  modelBytes=0;
  for(const name of models){
    const path=resolve(process.env.STT_MODEL_DIR,name);
    files.set('/asset/'+name,[path,'application/octet-stream']);
    modelBytes+=statSync(path).size;
  }
}else{
  const runtime=await readFile(join(voskRoot,'package/dist/vosk.js'));
  if(sha(runtime)!=='29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c')throw Error('Unexpected Vosk browser build');
  routes.set('/vosk.js',[runtime,'text/javascript']);
  routes.set('/', ['<!doctype html><meta charset="utf-8"><script src="/vosk.js"></script>', 'text/html']);
  const archive=resolve(voskRoot,which+'.tar.gz');
  files.set('/model.tar.gz',[archive,'application/octet-stream']);
  modelBytes=statSync(archive).size;
}
const vad=await readFile(vadPath);
if (sha(vad)!=='f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31')throw Error('Unexpected VAD build');
routes.set('/vad.onnx',[vad,'application/octet-stream']);
const ort = dirname(createRequire(import.meta.url).resolve('onnxruntime-web/wasm'));
for(const n of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])
  files.set('/'+n,[join(ort,n),n.endsWith('.mjs')?'text/javascript':'application/wasm']);
const server = createServer((req,res)=>{
  const u = new URL(req.url,'http://127.0.0.1').pathname;
  res.setHeader('Cache-Control','no-store');
  if(q4){
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  }
  if (files.has(u)) {
    const [path,type]=files.get(u);
    res.writeHead(200,{'Content-Type':type, 'Content-Length':statSync(path).size});
    return createReadStream(path).pipe(res);
  }
  if(!routes.has(u))return res.writeHead(404).end();
  const [body,type]=routes.get(u);res.writeHead(200,{'Content-Type':type});res.end(body);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
let browser;
try {
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await webkit.launch();
  const page=await browser.newPage({...devices['iPhone 13'], locale:'uk-UA'});
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.on('pageerror',e=>console.error(e.message));
  page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
  await page.goto(origin);
  const capabilities=await page.evaluate(async({sherpa,kind,paths,windowed,q4,cpuThreads})=>{
    const now=performance.now();
    async function setupSherpa(){
      const worker=q4?new Worker('/q4-worker.js',{type:'module'}):new Worker('/sherpa-worker.js');
      await new Promise((ok,fail)=>{
        const id=setTimeout(()=>fail(Error('Sherpa warmup timeout')),90000);
        worker.onerror=e=>{clearTimeout(id);fail(Error(e.message));};
        worker.onmessage=({data})=>{clearTimeout(id);if(data.event==='load')ok();else fail(Error(data.error??'Sherpa load failed'));};
        worker.postMessage({action:'init',kind,paths,windowed,cpuThreads});
      });
      return {KaldiRecognizer:class {
        constructor(){this.handlers={};worker.onmessage=({data})=>this.handlers[data.event]?.(data);worker.postMessage({action:'create'});}
        on(name,cb){this.handlers[name]=cb;}
        acceptWaveformFloat(samples){worker.postMessage({action:'chunk',samples},[samples.buffer]);}
        retrieveFinalResult(){worker.postMessage({action:'final'});}
        remove(){worker.postMessage({action:'remove'});}
      }};
    }
    const [model,ort]=await Promise.all([sherpa?setupSherpa():Vosk.createModel(location.origin+'/model.tar.gz',0),import('/ort.wasm.min.mjs')]);
    ort.env.wasm.numThreads=1;
    ort.env.wasm.proxy=false;
    ort.env.wasm.wasmPaths=location.origin+'/';
    const voice=await ort.InferenceSession.create('/vad.onnx',{executionProviders:['wasm']});
    const sr=new ort.Tensor('int64',BigInt64Array.of(16000n),[]);
    const wait=ms=>ms>0?new Promise(r=>setTimeout(r,ms)):Promise.resolve();
    function decodeWav(buf){
      const v=new DataView(buf);
      if(v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645)throw Error('Bad WAV');
      let fmt=false;
      for(let p=12;p+8<=v.byteLength;){
        const id=v.getUint32(p),n=v.getUint32(p+4,true);p+=8;
        if(p+n>v.byteLength)throw Error('Short chunk');
        if(id===0x666d7420){
          if(n<16||v.getUint16(p,true)!==1||v.getUint16(p+2,true)!==1||v.getUint32(p+4,true)!==16000||v.getUint16(p+14,true)!==16)throw Error('Expected mono PCM16/16000');
          fmt=true;
        }
        if(id===0x64617461&&fmt)return Float32Array.from({length:n/2},(_,i)=>v.getInt16(p+2*i,true)/32768);
        p+=n+(n&1);
      }
      throw Error('Missing audio');
    }
    globalThis.replayVosk=async(index)=>{
      const x=decodeWav(await (await fetch('/wav/'+index)).arrayBuffer());
      const durationMs=x.length/16;
      const rec=new model.KaldiRecognizer(16000);
      let resolveReply, rejectReply;
      const answer=m=>{if(resolveReply){const f=resolveReply;resolveReply=undefined;f(m);}};
      rec.on('partialresult',answer); rec.on('result',answer);
      rec.on('error',m=>{if(rejectReply)rejectReply(Error(m.error??'Vosk failed'));});
      function call(fn){
        return new Promise((ok,fail)=>{
          const timeout=setTimeout(()=>{resolveReply=undefined;rejectReply=undefined;fail(Error('Vosk Worker timeout'));},25000);
          resolveReply=m=>{clearTimeout(timeout);rejectReply=undefined;ok(m);};
          rejectReply=e=>{clearTimeout(timeout);resolveReply=undefined;fail(e);};
          fn();
        });
      }
      const commits=[];let partial='',snapshots=0,sendLagMs=0;
      let state=new ort.Tensor('float32',new Float32Array(256),[2,1,128]), voicePosition=0, lastActive=0, seen=false, voiced=false, until=0;
      async function silence(end){
        while(voicePosition+512<=end){
          const audio=new Float32Array(576), left=Math.max(0,voicePosition-64);
          audio.set(x.subarray(left,voicePosition+512),64-(voicePosition-left));
          const output=await voice.run({input:new ort.Tensor('float32',audio,[1,576]),state,sr});
          state=output.stateN;
          const p=output.output.data[0];voiced=p>=.5||(voiced&&p>=.35);
          voicePosition+=512;
          if(voiced){seen=true;lastActive=voicePosition;}
        }
        return seen && (end-lastActive)/16>=(windowed?640:896);
      }
      const start=performance.now();
      try{
        for(let l=0;l<x.length;){
          const end=Math.min(l+2560,x.length);
          await wait(start+end/16-performance.now());
          sendLagMs=Math.max(sendLagMs,performance.now()-start-end/16);
          const sent=x.slice(l,end);
          const [event,done]=await Promise.all([call(()=>rec.acceptWaveformFloat(sent,16000)),silence(end)]);
          until=end;
          if(event.event==='result'){if(event.result.text)commits.push(event.result.text);partial='';}
          else {partial=event.result.partial??'';if(partial)snapshots++;}
          if(done)break;
          l=end;
        }
        const beforeFinal=[...commits,partial].filter(Boolean).join(' ');
        const final=await call(()=>rec.retrieveFinalResult());
        if(final.result.text)commits.push(final.result.text);
        const elapsedMs=performance.now()-start;
        return {text:commits.join(' '),beforeFinal,snapshots,durationMs,elapsedMs,tailMs:elapsedMs-durationMs,sentUntilMs:until/16,sendLagMs};
      }finally{rec.remove();}
    };
    return {loadMs:performance.now()-now, webgpu:!!navigator.gpu, crossOriginIsolated,ua:navigator.userAgent};
  },{sherpa,kind:canonical,paths:models,windowed,q4,cpuThreads});
  const result={engine:xlsr?(windowed?'XLSR ORT WASM streaming windows':'XLSR ORT WASM full utterance'):q4?(windowed?'parakeet.js ORT WASM streaming':'parakeet.js ORT WASM final full utterance'):sherpa?(windowed?'sherpa-onnx WASM streaming windows':'sherpa-onnx WASM, final full utterance'):'vosk-browser WASM streaming',variant:which,browser:browser.version(),capabilities,modelBytes,threads:q4?cpuThreads:1,records:[]};
  const save=async()=>{await writeFile(output+'.tmp',JSON.stringify(result,null,2)+'\n');await rename(output+'.tmp',output);};
  if(process.env.STT_RESUME==='1'){
    let previous;
    try{previous=JSON.parse(await readFile(output,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(previous){
      for(const k of ['engine','variant','browser','modelBytes','threads'])
        if(previous[k]!==result[k])throw Error('Incompatible resume field '+k);
      if(previous.records.some((r,i)=>r.id!==manifest[i]?.id))throw Error('Incompatible resume corpus');
      result.records=previous.records;result.resumed=true;
    }
  }
  await save();
  for(const [i,row] of manifest.entries()){
    if(i<result.records.length)continue;
    if(process.env.STT_LIMIT && i>=Number(process.env.STT_LIMIT))break;
    const r=await page.evaluate(i=>globalThis.replayVosk(i),i);
    result.records.push({id:row.id,condition:row.condition,...r});
    await save();
    console.log(JSON.stringify({id:row.id, ...r}));
  }
}finally{await browser?.close();server.close();}
