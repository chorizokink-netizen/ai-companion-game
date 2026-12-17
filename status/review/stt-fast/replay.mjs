import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile, writeFile, rename} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {createRequire} from 'node:module';
import os from 'node:os';
import {webkit, devices} from '@playwright/test';

const [work, outfile, threadArg='4', frameArg='1000', flavor='normal', iso='headers'] = process.argv.slice(2);
const threads=+threadArg, frameMs=+frameArg;
if (!work || !outfile || ![1,2,4].includes(threads) || ![160,320,1000,1600].includes(frameMs) || !['normal','lowcpu','relaxed','segmented','vad-stop','vad-tail','vad-context'].includes(flavor) || !['headers','sw','none'].includes(iso))
  throw Error('replay.mjs STT_WORK OUTPUT [1|2|4] [160|320|1000|1600] [normal|lowcpu|relaxed|segmented|vad-stop|vad-tail|vad-context] [headers|sw|none]');
const bytes=(name)=>readFile(join(work,name));
const sha=b=>createHash('sha256').update(b).digest('hex');
const assets={
  '/single.wasm':['tinyasr/web/tinyasr'+(flavor==='relaxed'?'-relaxed':'')+'.wasm',flavor==='relaxed'?'17149fde54694979fb5472b29656e644e84f127bf36a564d22f72d60d184a95a':'7642ae2eb12ddaa1096ab9667b56a1a1989e5485f8a2c462bb0a592941093ad9'],
  '/mt.wasm':['tinyasr/web/tinyasr'+(flavor==='relaxed'?'-mt-relaxed':'-mt')+'.wasm',flavor==='relaxed'?'abbb47fcee9c37fcb4c11bb9eecab3ae55ce34e4e4669698705aadee6fedcc4f':'70e9a33bf166213d57c630b45add7e7553d318551107aee4dba6b99dfc095027'],
  '/vad':['tiny-assets/silero_vad.onnx','f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31'],
  '/model':['tiny-assets/en-ru-uk.tzf','78ab8bfdf294829dcc804ec9403283bb9ce4e69483ea59812c49ea5934b7ee69'],
};
const route=new Map();
for(const [url,[file,hash]] of Object.entries(assets)){
  const b=await bytes(file); if(sha(b)!==hash)throw Error('Asset checksum mismatch: '+file);
  route.set(url,[b,'application/octet-stream']);
}
const old=JSON.parse(await bytes('fixture/corpus.json')).entries;
const pinned=JSON.parse(await readFile(new URL('../stt/corpus.json',import.meta.url))).entries;
if(old.length!==20||pinned.length!==20)throw Error('Expected exactly 20 Pavel utterances');
for(const [i,row] of pinned.entries()){
  for(const key of ['id','text','wav','condition','sha256','testWavSha256'])
    if(row[key]!==old[i][key])throw Error('Manifest disagreement '+row.id);
  const clip=await bytes('fixture/'+row.wav);
  if(sha(clip)!==row.testWavSha256)throw Error('WAV mismatch '+row.id);
  route.set('/wav/'+i,[clip,'audio/wav']);
}
const upstreamHtml=await bytes('tinyasr/web/index.html');
if(sha(upstreamHtml)!=='a746539fed3889ba0e21d1e069cfeab028c4bac800a3681cb0f91aba6058468e')throw Error('Upstream JS digest mismatch');
const upstream=upstreamHtml.toString('utf8');
const script=name=>{
  const m=upstream.match(new RegExp('<script id="'+name+'" type="text/plain">([\\s\\S]*?)</script>'));
  if(!m)throw Error('Missing upstream block '+name);
  return m[1];
};
const worker0=script('worker-src');
const low=['lowcpu','vad-stop','vad-tail','vad-context'].includes(flavor);
let worker=low?worker0.replaceAll('BEAM, 0);','BEAM, 1);'):worker0;
if(['vad-tail','vad-context'].includes(flavor)){
  const marker='    } else if (m.type === "file") {';
  if(!worker.includes(marker))throw Error('Unsupported Worker ABI');
  // Drop only benchmark session state on the streaming lane; do not run a hidden full-file finalization.
  worker=worker.replace(marker,'    } else if (m.type === "discard") {\n'+
    '      if (S) { x.tinyasr_session_free(S); S = 0; } postMessage({type:"discarded"});\n'+marker);
}
if(low&&worker===worker0)throw Error('Upstream low CPU ABI changed');
route.set('/asr.js',[script('threads-src')+worker,'text/javascript']);
route.set('/helper.js',[script('helper-src'),'text/javascript']);
route.set('/', ['<!doctype html><meta charset="utf-8"><title>STT benchmark</title>', 'text/html']);
if(iso==='sw'){
  const sw=await bytes('tinyasr/web/sw.js');
  if(sha(sw)!=='39df80c9549ab82596751edc778d1c7f3173c960bccd461586789c716efd93b3')throw Error('Upstream SW digest mismatch');
  route.set('/sw.js',[sw,'text/javascript']);
}
if(['vad-stop','vad-tail','vad-context'].includes(flavor)){
  const resolveOrt=createRequire(import.meta.url).resolve('onnxruntime-web/wasm');
  for(const name of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']){
    const b=await readFile(join(dirname(resolveOrt),name));
    route.set('/'+name,[b,name.endsWith('.mjs')?'text/javascript':'application/wasm']);
  }
}
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const entry=route.get(path);
  if(!entry){res.writeHead(404);res.end();return;}
  if(iso==='headers'){
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  }
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',entry[1]);res.end(entry[0]);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
let browser;
try {
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await webkit.launch();
  const page=await browser.newPage({...devices['iPhone 13'], locale:'uk-UA'});
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin);
  if(iso==='sw'){
    await page.evaluate(async()=>{
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      if(!navigator.serviceWorker.controller) await new Promise((resolve,reject)=>{
        const id=setTimeout(()=>reject(Error('No service worker controller')),10000);
        const done=()=>{clearTimeout(id);resolve();};
        navigator.serviceWorker.addEventListener('controllerchange',done,{once:true});
        if(navigator.serviceWorker.controller)done();
      });
    });
    await page.reload();
  }
  const capability=await page.evaluate(async({threads,segmented,vadStop,tailOnly,contextual})=>{
    const checked=async path=>{const r=await fetch(path);if(!r.ok)throw Error(path);return r;};
    const get=async path=>(await checked(path)).arrayBuffer();
    const [wasm,vad,model,multi,helper]=await Promise.all([get('/single.wasm'),get('/vad'),get('/model'),threads>1?get('/mt.wasm'):null,(await checked('/helper.js')).text()]);
    const pool=Array.from({length:segmented||tailOnly?2:1},()=>new Worker('/asr.js'));
    function wait(worker, type, message, transfer=[]){
      return new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>finish(null,Error('Worker timeout: '+type)),90000);
        const onError=e=>finish(null,Error(e.message||'ASR worker failed'));
        const onMessage=e=>{
          if(e.data.type===type)finish(e.data);
          if(e.data.type==='error')finish(null,Error(e.data.text));
        };
        function finish(value,error){
          clearTimeout(timeout);
          worker.removeEventListener('message',onMessage);
          worker.removeEventListener('error',onError);
          if(error)reject(error);else resolve(value);
        }
        worker.addEventListener('message',onMessage);
        worker.addEventListener('error',onError);
        worker.postMessage(message,transfer);
      });
    }
    let ort, voice;
    if(vadStop){
      ort=await import('/ort.wasm.min.mjs');
      ort.env.wasm.numThreads=1;
      ort.env.wasm.proxy=false;
      ort.env.wasm.wasmPaths=location.origin+'/';
      voice=await ort.InferenceSession.create(vad,{executionProviders:['wasm']});
    }
    const modelKey='en-ru-uk';
    const warm=performance.now();
    const ready=await Promise.all(pool.map(worker=>wait(worker,'ready',{type:'init',wasm,vad,mt:multi,threads,helper})));
    await Promise.all(pool.map(worker=>wait(worker,'loaded',{type:'model',file:modelKey,buf:model})));
    const warmupMs=performance.now()-warm;
    const startSession=worker=>worker.postMessage({type:'start',file:modelKey,langs:'uk',start:'uk'});
    const pcm=buffer=>{
      const v=new DataView(buffer);
      if(v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645)throw Error('Invalid WAV');
      let fmt=false;
      for(let p=12;p+8<=v.byteLength;){
        const id=v.getUint32(p),n=v.getUint32(p+4,true);p+=8;
        if(p+n>v.byteLength)throw Error('Truncated WAV chunk');
        if(id===0x666d7420){
          if(n<16||v.getUint16(p,true)!==1||v.getUint16(p+2,true)!==1||v.getUint32(p+4,true)!==16000||v.getUint16(p+14,true)!==16)throw Error('Expected mono PCM16/16000');
          fmt=true;
        }
        if(id===0x64617461){
          if(!fmt||n%2)throw Error('Invalid data chunk');
          const audio=new Float32Array(n/2);
          for(let i=0;i<audio.length;i++)audio[i]=v.getInt16(p+2*i,true)/32768;
          return audio;
        }
        p+=n+(n&1);
      }
      throw Error('Missing audio samples');
    };
    const toText=words=>words.reduce((line,w)=>line+(line&&!w.join?' ':'')+w.text,'').trim();
    const delay=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
    const collect=(w,send,type,transfer=[])=>{
      const events=[];
      const onEvent=e=>{if(e.data.type==='events')events.push(...e.data.ev);};
      w.addEventListener('message',onEvent);
      return wait(w,type,send,transfer).then(()=>events).finally(()=>w.removeEventListener('message',onEvent));
    };
    if (!segmented) {
      startSession(pool[0]);
      const audio=new Float32Array(16000);
      pool[0].postMessage({type:'audio',x:audio},[audio.buffer]);
      await wait(pool[0],'stopped',{type:'stop'});
    } else await Promise.all(pool.map(w=>collect(w,{type:'file',file:modelKey,langs:'uk',x:new Float32Array(16000)},'filedone')));
    if(tailOnly)await collect(pool[1],{type:'file',file:modelKey,langs:'uk',x:new Float32Array(16000)},'filedone');
    const strip=s=>s.toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]+/gu,'');
    function spliceTail(prefix,tail,split){
      const fix=prefix.filter(w=>(w.start+w.end)/2<split);
      const add=tail.filter(w=>(w.start+w.end)/2>=split);
      let matched=0;
      for(let n=1;n<=Math.min(4,fix.length,add.length);n++){
        if(fix.slice(-n).every((w,i)=>strip(w.text)&&strip(w.text)===strip(add[i].text)&&
            Math.abs(w.end-add[i].end)<.55))matched=n;
      }
      return [...fix,...add.slice(matched)];
    }
    globalThis.replay=async(index,frameMs)=>{
      const x=pcm(await get('/wav/'+index));
      const step=16*(segmented?320:frameMs), durationMs=x.length/16;
      let state=vadStop?new ort.Tensor('float32',new Float32Array(256),[2,1,128]):null;
      const sr=vadStop?new ort.Tensor('int64',BigInt64Array.of(16000n),[]):null;
      let voiced=false, seenSpeech=false, voicePosition=0, lastActive=0, sentUntilMs=0, vadCut=false;
      async function voiceCut(r){
        while(voicePosition+512<=r){
          const audio=new Float32Array(576), left=Math.max(0,voicePosition-64);
          audio.set(x.subarray(left,voicePosition+512),64-(voicePosition-left));
          const output=await voice.run({input:new ort.Tensor('float32',audio,[1,576]),state,sr});
          state=output.stateN;
          const p=output.output.data[0];
          voiced=p>=.5||(voiced&&p>=.35);
          voicePosition+=512;
          if(voiced){seenSpeech=true;lastActive=voicePosition;}
        }
        // Fixed causal endpoint rule; no annotation or transcript read here.
        return seenSpeech && (r-lastActive)/16>=(contextual ? 896 : 640);
      }

      const start=performance.now();
      const worker=pool[0];
      const commits=[];let partial=[], beforeEnd='', snapshots=0, endpoint=null;
      const onEvent=e=>{
        if(e.data.type!=='events')return;
        for(const row of e.data.ev){
          if(row.type==='commit') {commits.push(...row.words);partial=[];}
          if(row.type==='replace') {commits.splice(0,commits.length,...row.words);partial=[];}
          if(row.type==='partial')partial=[...row.open,...row.tail];
          if(row.type==='eou'&&row.p>=.5)endpoint=row.at;
        }
        if(performance.now()-start<durationMs){
          beforeEnd=toText([...commits,...partial]);snapshots++;
        }
      };
      if(!segmented){startSession(worker);worker.addEventListener('message',onEvent);}
      const segments=[], queues=pool.map(()=>Promise.resolve());
      let sendLagMs=0, segmentStart=0, quietFloor=Infinity;
      const frameRms=(l,r)=>{
        let e=0;
        for(let i=l;i<r;i++)e+=x[i]*x[i];
        return Math.sqrt(e/Math.max(1,r-l));
      };
      try{
        for(let l=0,r=Math.min(step,x.length);l<x.length;l=r,r=Math.min(x.length,r+step)){
          await delay(start+r/16-performance.now());
          sendLagMs=Math.max(sendLagMs,performance.now()-start-r/16);
          sentUntilMs=r/16;
          if(segmented){
            // Short independent full-context passes, overlapping only adjacent left audio.
            // Worker dispatch proceeds in real time; no future samples are visible.
            const rms=frameRms(Math.max(segmentStart,r-1920),r);
            if(r-l>=1920) quietFloor=Math.min(quietFloor,rms);
            const age=(r-segmentStart)/16;
            // Cut on a quiet frame after at least 960 ms, otherwise bound latency by frameMs.
            const quiet=rms <= Math.max(.002, Math.min(.035,quietFloor*1.35));
            if(r!==x.length&&age<frameMs&&!(age>=960&&quiet)) continue;
            const k=segments.length, left=segmentStart, from=Math.max(0,left-9600);
            segmentStart=r;
            const audio=x.slice(from,r);
            const lane=k%pool.length;
            const job=queues[lane].then(()=>collect(pool[lane],{type:'file',file:modelKey,langs:'uk',x:audio},'filedone',[audio.buffer]))
              .then(ev=>ev.flatMap(e=>e.words??[]).filter(w=>left===0||(w.start+w.end)*8000+from>left)
                .map(w=>({...w,start:w.start+from/16000,end:w.end+from/16000})));
            queues[lane]=job;
            job.catch(()=>{});
            segments.push(job);
          } else {
            const audio=x.slice(l,r);worker.postMessage({type:'audio',x:audio},[audio.buffer]);
            if(vadStop&&await voiceCut(r)){vadCut=true;break;}
          }
        }
        let text;
        if(tailOnly){
          const stop=Math.round(sentUntilMs*16);
          const from=Math.max(0,stop-(contextual?38400:32000)), split=from===0?0:from/16000+(contextual ? .65 : .50);
          const tail=x.slice(from,stop);
          const ev=await collect(pool[1],{type:'file',file:modelKey,langs:'uk',x:tail},'filedone',[tail.buffer]);
          const words=ev.flatMap(e=>e.words??[]).map(w=>({...w,start:w.start+from/16000,end:w.end+from/16000}));
          text=toText(spliceTail([...commits,...partial],words,split));
        } else if(segmented)text=toText((await Promise.all(segments)).flat());
        else {await wait(worker,'stopped',{type:'stop'});text=toText(commits);}
        const elapsedMs=performance.now()-start;
        if(tailOnly)await wait(worker,'discarded',{type:'discard'});
        return {text,beforeEnd,snapshots,durationMs,elapsedMs,tailMs:elapsedMs-durationMs,sendLagMs,endpoint,sentUntilMs,vadCut};
      }finally{if(!segmented)worker.removeEventListener('message',onEvent);}
    };
    let webgpu=false;
    try{webgpu=!!(await navigator.gpu?.requestAdapter());}catch{}
    return {threads:ready.map(r=>r.threads),isolated:crossOriginIsolated,webgpu,userAgent:navigator.userAgent,warmupMs};
  }, {threads,segmented:flavor==='segmented',vadStop:['vad-stop','vad-tail','vad-context'].includes(flavor),tailOnly:['vad-tail','vad-context'].includes(flavor),contextual:flavor==='vad-context'});
  if(threads>1&&capability.threads.some(t=>t!==threads))throw Error('Worker fell back: '+JSON.stringify(capability));
  const result={threads,frameMs,flavor,iso,browser:browser.version(),capability,cpu:os.cpus()[0].model,assetBytes:['/model','/vad',threads>1?'/mt.wasm':'/single.wasm'].reduce((n,k)=>n+route.get(k)[0].length,0),records:[]};
  const save=async()=>{await writeFile(outfile+'.tmp',JSON.stringify(result,null,2)+'\n');await rename(outfile+'.tmp',outfile);};
  if (process.env.STT_RESUME==='1'){
    try{
      const cached=JSON.parse(await readFile(outfile,'utf8'));
      for(const key of ['threads','frameMs','flavor','iso','browser','cpu','assetBytes'])
        if(cached[key]!==result[key])throw Error('Resume configuration mismatch: '+key);
      if(JSON.stringify(cached.capability.threads)!==JSON.stringify(result.capability.threads)||
        cached.capability.isolated!==result.capability.isolated)throw Error('Resume backend changed');
      if(cached.records.some((r,i)=>r.id!==pinned[i]?.id||r.condition!==pinned[i]?.condition||!Number.isFinite(r.tailMs)))throw Error('Resume record mismatch');
      result.records=cached.records;
      result.resumed=true;
    } catch (e){if(e.code!=='ENOENT')throw e;}
  }
  await save();
  const count=Number(process.env.STT_LIMIT??'20');
  if(!Number.isInteger(count)||count<1||count>20)throw Error('Invalid STT_LIMIT');
  for(const [index,f] of pinned.slice(0,count).entries()){
    if(index<result.records.length)continue;
    const data=await page.evaluate(({index,frameMs})=>globalThis.replay(index,frameMs),{index,frameMs});
    result.records.push({id:f.id,condition:f.condition,...data});
    console.log(JSON.stringify(result.records.at(-1)));await save();
  }
} finally {try{await browser?.close();} finally{server.close();}}
