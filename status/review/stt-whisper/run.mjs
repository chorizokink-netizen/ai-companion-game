import { readFile,writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { dirname,join,resolve,extname,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { makeRecognizer, wavPCM16 } from './recognize.mjs';
const [work, mode, model, dtype, device, destination]=process.argv.slice(2);
if(!work||!mode||!model||!dtype||!device||!destination)throw Error('run.mjs WORK node|webkit|chromium MODEL q4|q8 cpu|wasm|webgpu OUTPUT');
const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here, '../../..');
const files=JSON.parse(await readFile(join(work,'fixture/corpus.json'),'utf8')).entries;
const pinned=JSON.parse(await readFile(resolve(here,'../stt/corpus.json'),'utf8')).entries;
if(files.length!==20||pinned.length!==20)throw Error('Expected exactly 20 Pavel utterances');
for(const [i,f] of files.entries()){
  const ref=pinned[i];
  for(const key of ['id','text','wav','condition','sha256','testWavSha256'])
    if(ref[key]!==f[key])throw Error('Pavel manifest mismatch: '+key+' '+f.id);
  const buffer=await readFile(join(work,'fixture',f.wav));
  if(createHash('sha256').update(buffer).digest('hex')!==ref.testWavSha256)
    throw Error('Pavel fixture digest mismatch: '+f.id);
}

const initial={ model,dtype,device,mode, cpu:os.cpus()[0].model, host:os.platform()+' '+os.arch(),
               modelCorpus: 'status/review/stt/corpus.json (20 exact test WAVs)', records:[] };
const dest=resolve(destination);
const limit=process.env.STT_LIMIT==null?20:Number(process.env.STT_LIMIT);
if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('STT_LIMIT must be 1..20');
if(process.env.STT_RESUME==='1'){
  try{
    const old=JSON.parse(await readFile(dest,'utf8'));
    for(const k of ['mode','model','dtype','device','host','cpu']){
      if(old[k]!==initial[k])throw Error('Different benchmark: '+k);
    }
    const ids=new Set(old.records.map(r=>r.id));
    if(ids.size!==old.records.length||[...ids].some(id=>!files.some(f=>f.id===id)))throw Error('Invalid prior run');
    initial.records=old.records;
    initial.resumed=true;
  }catch(e){if(e.code!=='ENOENT')throw e;}
}
const seen=new Set(initial.records.map(r=>r.id));
const pending=files.slice(0,limit).filter(f=>!seen.has(f.id));

async function save(){await writeFile(dest,JSON.stringify(initial,null,2)+'\n');}
let b, server, recognizer, p;
try {
  if(mode==='node') {
    const api=await import('@huggingface/transformers');
    recognizer=await makeRecognizer(api,{model,dtype,device,modelRoot:resolve(work,'models')+sep});
    Object.assign(initial,{ loadMs:recognizer.loadMs,warmMs:recognizer.warmMs });
    for(const f of pending){
      const raw=await readFile(join(work,'fixture',f.wav));
      const pcm=wavPCM16(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
      const row={id:f.id,condition:f.condition, ...await recognizer.decode(pcm)};
      initial.records.push(row); console.log(JSON.stringify(row));await save();
    }
  } else {
    const asset=resolve(root,'node_modules/@huggingface/transformers/dist');
    const roots={ '/model/':resolve(work,'models'), '/wav/':resolve(work,'fixture'), '/runtime/':asset, '/bench/':here, '/bundle/':resolve(work,'web'), '/tiny/':resolve(work,'tiny-assets') };
    server=createServer((req,res)=>{
      const url=new URL(req.url,'http://127.0.0.1');
      if(url.pathname==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><title>Offline ASR evaluation</title>');return;}
      try{
        const match=Object.keys(roots).find(k=>url.pathname.startsWith(k));if(!match)throw Error();
        const base=realpathSync(roots[match]);const target=realpathSync(join(base,url.pathname.slice(match.length)));
        if(!target.startsWith(base+sep))throw Error();
        const content={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.wav':'audio/wav','.json':'application/json','.onnx':'application/octet-stream'};
        res.setHeader('content-type',content[extname(target)] || 'application/octet-stream');
        const s=createReadStream(target);s.on('error',()=>res.destroy());s.pipe(res);
      }catch{res.writeHead(404);res.end('Not found');}
    });
    await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
    const origin='http://127.0.0.1:'+server.address().port;
    const { [mode]:engine, devices }=await import('playwright');
    const args=mode==='chromium'&&device==='webgpu'?['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-vulkan-surface']:undefined;
    b=await engine.launch({args,env:{...process.env,LIBGL_ALWAYS_SOFTWARE:'1',LP_NUM_THREADS:'4'}});
    p=await b.newPage({...devices['iPhone 13'], locale:'uk-UA'});
    p.setDefaultTimeout(180000);
    await p.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await p.goto(origin);
    initial.browserVersion=b.version();
    initial.browser=await p.evaluate(async()=>{
      const a=await navigator.gpu?.requestAdapter();
      return {ua:navigator.userAgent,secure:isSecureContext,isolated:crossOriginIsolated,webgpu:!!navigator.gpu,adapter:!!a,
              adapterInfo:a?.info?{vendor:a.info.vendor,architecture:a.info.architecture,description:a.info.description}:null,
              features:a?[...a.features]:[], webSpeech:typeof (window.SpeechRecognition||window.webkitSpeechRecognition)};
    });
    console.log(JSON.stringify(initial.browser));
    if(device==='webgpu'&&!initial.browser.adapter)throw Error('WebGPU adapter unavailable');
    Object.assign(initial, await p.evaluate(async({model,dtype,device})=>{
      const bench=await import('/bench/recognize.mjs');
      globalThis.wavPCM16=bench.wavPCM16;
      const r=model==='tinyasr'
        ? await (await import('/bench/tinyasr-probe.mjs')).makeTinyProbe('/tiny/')
        : await bench.makeRecognizer(await import('/bundle/transformers.mjs'),{model,dtype,device,modelRoot:'/model/',wasmRoot:'/runtime/'});
      globalThis.recognizer=r;
      return {loadMs:r.loadMs,warmMs:r.warmMs};
    },{model,dtype,device}));
    await save();
    for(const f of pending){
      const row=await p.evaluate(async f=>{
        const res=await fetch('/wav/'+f.wav);
        if(!res.ok)throw Error('Missing test fixture');
        const pcm=wavPCM16(await res.arrayBuffer());
        return {id:f.id,condition:f.condition,...await recognizer.decode(pcm)};
      },f);
      initial.records.push(row); console.log(JSON.stringify(row));await save();
    }
  }
}catch(e){initial.error=String(e); console.error(e);process.exitCode=1;}
finally{await save();await recognizer?.close();await b?.close();server?.close();}
