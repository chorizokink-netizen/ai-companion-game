import http from 'node:http';
import fs from 'node:fs/promises';
import {createReadStream,appendFileSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {performance} from 'node:perf_hooks';

const require=createRequire(import.meta.url);
const {webkit,chromium,devices}=require(process.env.REACTION_PLAYWRIGHT_MODULE||'playwright');
const [engine,profile,network,durationArg='600']=process.argv.slice(2);
const seconds=Number(durationArg), fixture=JSON.parse(await fs.readFile(process.env.REACTION_EXACT_FIXTURE,'utf8'));
const dist=path.resolve(process.env.REACTION_DIST), out=path.resolve(process.env.REACTION_RUN_DIR);
assert.ok(['webkit','chromium'].includes(engine)&&['iPhone 13','iPhone SE'].includes(profile)&&[45,600].includes(seconds));
const networks={'4G':{mbps:12,rttMs:70},'3G':{mbps:0.4,rttMs:400}};
const net=networks[network]; assert.ok(net);
const warm=process.env.REACTION_WARM_PROFILE==='1';
const diskSeed=warm&&process.env.REACTION_LIVE_SEED!=='1';
let shaperNet=warm?networks['4G']:net;
const portrait=profile==='iPhone 13'?'mira-1':'marko-1';
const gender=portrait==='mira-1'?'female':'male';
const seedVoiceFiles=['uk_UA-ukrainian_tts-medium-q8.onnx','uk_UA-ukrainian_tts-medium.onnx.json','ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs'];
const sha=raw=>createHash('sha256').update(raw).digest('hex');
for(const [file,expected] of Object.entries(fixture.files))assert.equal(sha(await fs.readFile(path.join(dist,file))),expected,file);
const seedFiles=[];
if(diskSeed){
 for(const [rel,expected] of Object.entries(fixture.files)){
  if(rel.startsWith('video-mode/media-r5/neural-packs/v4/'+portrait+'/')){
   seedFiles.push({rel,expected,size:(await fs.stat(path.join(dist,rel))).size,type:'pack'});
  }
 }
 assert.ok(seedFiles.length>100,'incomplete signed warm seed files');
 for(const name of seedVoiceFiles){
  const rel='video-mode/voice/'+name,f=path.join(dist,rel);
  const h=createHash('sha256');for await(const chunk of createReadStream(f))h.update(chunk);
  const expected=h.digest('hex');fixture.files[rel]=expected;
  seedFiles.push({rel,expected,size:(await fs.stat(f)).size,type:'voice'});
 }
}
await fs.mkdir(out,{recursive:true});
const log=(event,data={})=>appendFileSync(path.join(out,'events.ndjson'),JSON.stringify({event,utc:new Date().toISOString(),...data})+'\n');
const cache={requests:0,bytes:0,aborted:0,errors:0,paths:new Set(),routes:{},byPath:{},firstWriteMs:null,lastWriteMs:null};
const wire=[];
const routes=(url)=>url.includes('media-r5')?'speech/state media':url.includes('voice')?'voice models':'app/iframe';
const settle=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
// A wedged browser can stop answering evaluate() even while the transport
// remains open. Keep the report clock and missing-turn accounting alive.
const bounded=(task,ms=5000)=>{let timer;return Promise.race([
 task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Browser evaluation exceeded '+ms+' ms')),ms);})
]).finally(()=>clearTimeout(timer));};
const rateEpoch=performance.now();

let permittedAt=performance.now();
async function globalLimit(n){
 const start=Math.max(permittedAt,performance.now());
 permittedAt=start+n/(shaperNet.mbps*1e6/8/1000);
 const wait=permittedAt-performance.now();
 if(wait>0)await settle(wait);
}
const prefix='/ai-companion-game/';
const types={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.svg':'image/svg+xml','.glb':'model/gltf-binary','.m4a':'audio/mp4','.mp4':'video/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const server=http.createServer(async(req,res)=>{
 let stream;
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(!['GET','HEAD'].includes(req.method)||!pathname.startsWith(prefix)){res.writeHead(404).end();return;}
  const suffix=decodeURIComponent(pathname.slice(prefix.length))+(pathname.endsWith('/')?'index.html':'');
  if(diskSeed&&suffix==='__soak_seed'){
   const body='<!doctype html><meta charset=utf-8><title>Private cold/warm fixture setup</title>';
   await settle(shaperNet.rttMs);
   res.writeHead(200,{'content-type':'text/html','content-length':Buffer.byteLength(body)}).end(body);
   return;
  }
  const filename=path.resolve(dist,suffix);
  if(!filename.startsWith(dist+path.sep)){res.writeHead(403).end();return;}
  const stats=await fs.stat(filename);
  if(!stats.isFile()){res.writeHead(404).end();return;}
  const group=routes(suffix), bucket=cache.routes[group]??={requests:0,bytes:0};
  cache.requests++;cache.paths.add(suffix);bucket.requests++;
  let start=0,end=stats.size-1,status=200;
  const match=req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if(match){
   if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
   else if(match[2])start=Math.max(0,stats.size-Number(match[2]));
   if(start>end||start<0){res.writeHead(416,{'content-range':'bytes */'+stats.size}).end();return;}
   status=206;
  }
  await settle(shaperNet.rttMs);
  if(res.destroyed){cache.aborted++;return;}
  res.writeHead(status,{'content-type':types[path.extname(filename)]||'application/octet-stream','accept-ranges':'bytes','content-length':Math.max(0,end-start+1),'cache-control':'max-age=0',...(fixture.files[suffix]?{'x-soak-sha256':fixture.files[suffix]}:{}),...(status===206?{'content-range':`bytes ${start}-${end}/${stats.size}`}:{})});
  if(req.method==='HEAD'||end<start){res.end();return;}
  stream=createReadStream(filename,{start,end,highWaterMark:16384});
  for await (const bytes of stream){
   await globalLimit(bytes.length);
   if(res.destroyed){cache.aborted++;break;}
   cache.bytes+=bytes.length;bucket.bytes+=bytes.length;
   cache.byPath[suffix]=(cache.byPath[suffix]||0)+bytes.length;
   const sentAt=performance.now();
   cache.lastWriteMs=Math.round(sentAt-rateEpoch);cache.firstWriteMs??=cache.lastWriteMs;
   wire.push([sentAt,bytes.length]);
   if(!res.write(bytes))await new Promise(r=>{
    const finish=()=>{res.off('drain',finish);res.off('close',finish);r();};
    res.once('drain',finish);res.once('close',finish);
   });
  }
  if(!res.destroyed)res.end();
 }catch(e){if(!res.headersSent&&!res.destroyed)res.writeHead(e.code==='ENOENT'?404:500).end();else if(!res.destroyed)res.destroy();if(e.code!=='ENOENT')cache.errors++;if(e.code==='ENOENT')log('local-404',{request:req.url});}
 finally{stream?.destroy();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const exec=promisify(execFile);
async function memory(){
 const pid=process.pid;
 if(process.platform==='linux'){
  const proc=await fs.readdir('/proc');
  const pp=new Map();
  await Promise.all(proc.filter(x=>/^\d+$/.test(x)).map(async id=>{
   const stat=await fs.readFile('/proc/'+id+'/stat','utf8').catch(()=>null);
   if(!stat)return;
   const m=stat.match(/^\d+ \((.*)\) [A-Z] (\d+)/);
   if(m)pp.set(Number(id),{ppid:Number(m[2]),name:m[1]});
  }));
  const rooted=new Set([pid]);let changed;
  do{changed=false;for(const [id,p] of pp)if(!rooted.has(id)&&rooted.has(p.ppid)){rooted.add(id);changed=true;}}while(changed);
  const own=[...rooted].filter(id=>id!==pid);
  let pss=0, measured=0, missed=[], processPss=[];
  for(const id of own){
   const b=await fs.readFile('/proc/'+id+'/smaps_rollup','utf8').catch(()=>null);
   const p=Number(b?.match(/^Pss:\s+(\d+) kB$/m)?.[1]);
   if(Number.isFinite(p)){pss+=p;measured++;processPss.push({pid:id,name:pp.get(id)?.name,pssBytes:p*1024});}else missed.push(id);
  }
  return {metric:'Linux browser descendant tree PSS (KiB × 1024)',bytes:measured?pss*1024:null,processes:own.length,measured,missed,processPss};
 }
 if(process.platform==='win32'){
  const source=`$root=${pid};$all=Get-CimInstance Win32_Process;$ids=[System.Collections.Generic.HashSet[int]]::new();[void]$ids.Add($root);do{$n=$ids.Count;foreach($p in $all){if($ids.Contains([int]$p.ParentProcessId) -and $p.Name -match '^(chrome|msedge|chromium|chrome_crashpad_handler)\.exe$'){[void]$ids.Add([int]$p.ProcessId)}}}while($ids.Count -gt $n);[void]$ids.Remove($root);$perf=@(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object {$ids.Contains([int]$_.IDProcess)});$sum=($perf | Measure-Object WorkingSetPrivate -Sum).Sum;@{bytes=if($perf.Count){$sum}else{$null};processes=$ids.Count;measured=$perf.Count;privateCommit=($all | Where-Object {$ids.Contains([int]$_.ProcessId)}|Measure-Object PrivatePageCount -Sum).Sum}|ConvertTo-Json -Compress`;
  const result=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',source],{timeout:12_000}).then(x=>JSON.parse(x.stdout),e=>({bytes:null,error:String(e)}));
  return {metric:'Windows browser descendant private resident working set, bytes; separate private commit',...result};
 }
 return {metric:'unavailable',bytes:null};
}
const lines=[
 ['Мені сумно, я сьогодні дуже втомилася','empathy'],
 ['Нарешті вдалося! У мене чудова новина!','smile'],
 ['До зустрічі!','farewell'],
 ['Мені сумно й важко на душі: день не вдався.','empathy'],
 ['Маю гарну новину: у мене все вийшло!','smile'],
 ['До побачення!','farewell']
];
const engineOptions=engine==='chromium'?{channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}:
 {headless:true,...(process.env.REACTION_WEBKIT_PATH?{executablePath:process.env.REACTION_WEBKIT_PATH}:null)};
let crashAt=null,browser,context,page,frame,connectedNetwork=null,attemptStart=null,attemptElapsed=null,seedReceipt=null,t0=null,end=null,gateError=null, memoryTimer=null, memoryFlight=null;
const mem=[], turns=[], jsErrors=[], external=new Set(), expected=[];
const recordMemory=async(slot)=>{
 const row={...await memory(),slot,elapsedMs:t0===null?null:Math.round(performance.now()-t0)};
 mem.push(row);log('memory',row);
};
const ready=()=>{const c=document.querySelector('#call');const v=c?.querySelector('video.film[data-front="true"][data-ready="true"]');
 return c?.dataset.audio==='idle'&&c?.dataset.clip==='listen'&&c?.dataset.motionSource==='leonid-v4'&&v?.videoWidth>0&&Number(getComputedStyle(v).opacity)>0.01;};
try{
 log('setup',{engine,profile,network,seconds,net,portrait,cacheProfile:warm?'warm-cache':'cold',fixture});
 browser=await (engine==='chromium'?chromium:webkit).launch(engineOptions);
 context=await browser.newContext({...devices[profile],locale:'uk-UA'});
 context.on('request',req=>{const url=new URL(req.url());if(['http:','https:'].includes(url.protocol)&&url.origin!==origin)external.add(url.origin);});
 await context.addInitScript(({prefix,gender})=>{
  if(!location.pathname.startsWith(prefix))return;
  Date.prototype.getHours=()=>12;
  if(location.pathname.endsWith('/video-mode/')){
   window.reactionProbeRows=[]; window.__tykhoReactionProbe=row=>window.reactionProbeRows.push(row);
   // Text is typed through the real call UI; deterministic microphone stub is
   // unused by the send action. No text-to-audio, video, or reply mocking.
   const mic=class{start(){queueMicrotask(()=>this.onstart?.());}abort(){}};
   Object.defineProperty(window,'SpeechRecognition',{value:mic});
   Object.defineProperty(window,'webkitSpeechRecognition',{value:mic});
   return;
  }
  localStorage.setItem('tykho:age','true');localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
  localStorage.setItem('tykho:call-memory-browser','off');localStorage.setItem('tykho:call-output',JSON.stringify({volume:10,muted:false,subtitles:true}));
  localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'mira-1',male:'marko-1'}}));
 },{prefix,gender});
 page=await context.newPage();
 page.on('pageerror',err=>{jsErrors.push(String(err));log('pageerror',{message:String(err)});});
 page.on('crash',()=>{crashAt=performance.now();log('renderer-crash',{elapsedMs:t0===null?null:Math.round(crashAt-t0)});});
 if(diskSeed){
  const started=performance.now();
  log('warm-disk-seed-start',{files:seedFiles.length,...shaperNet});
  await page.goto(origin+prefix+'__soak_seed',{waitUntil:'domcontentloaded',timeout:12000});
  const result=await page.evaluate(async({prefix,seedFiles})=>{
   const args={updateViaCache:'none'};
   const root=new URL(prefix,location.origin), video=new URL('video-mode/',root);
   const packKey='tykho-preview:neural-media-graded-r5:'+video.pathname;
   const voiceKey='tykho-preview:voice-v3:'+video.pathname;
   const complete=(async()=>{
    const registrations=await Promise.all([navigator.serviceWorker.register(new URL('sw.js',root),args),navigator.serviceWorker.register(new URL('offline.js',video),args)]);
    const buckets={pack:await caches.open(packKey),voice:await caches.open(voiceKey)};
    const totals={pack:0,voice:0,files:0};
    for(const f of seedFiles){
     const u=new URL(f.rel,root),r=await fetch(u,{credentials:'same-origin',cache:'reload',redirect:'error'});
     if(r.status!==200||r.headers.get('x-soak-sha256')!==f.expected||Number(r.headers.get('Content-Length'))!==f.size)throw Error('Warm seed response did not match '+f.rel);
     if(f.type==='pack'){
      const bytes=await r.arrayBuffer();
      const dig=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
      if(bytes.byteLength!==f.size||dig!==f.expected)throw Error('Warm signed bytes differ for '+f.rel);
      await buckets[f.type].put(u,new Response(bytes,{headers:r.headers}));
     }else await buckets[f.type].put(u,r);
     const saved=await buckets[f.type].match(u);
     if(saved?.headers.get('x-soak-sha256')!==f.expected||Number(saved.headers.get('Content-Length'))!==f.size)throw Error('Missing warm cache key for '+f.rel);
     totals[f.type]+=f.size;totals.files++;
    }
    while(registrations.some(r=>r.active?.state!=='activated'))await new Promise(r=>setTimeout(r,200));
    return {warmReady:true,strategy:'direct exact signed disk cache prefill; no seed Video renderer or Piper worker',totals,packKey,voiceKey,workerScopes:registrations.map(r=>r.scope)};
   })();
   let timer;
   try{return await Promise.race([complete,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Warm disk seed deadline')),180000);})]);}
   finally{clearTimeout(timer);}
  },{prefix,seedFiles});
  seedReceipt={...result,seedMs:Math.round(performance.now()-started),...shaperNet,bytes:cache.bytes,requests:cache.requests};
  shaperNet=net;permittedAt=performance.now();
  log('warm-disk-seeded',seedReceipt);
 }else if(warm){
  const seed=page;
  const start=performance.now();
  log('warm-seed-start',{...shaperNet});
  await seed.bringToFront().catch(()=>{});
  await seed.goto(origin+prefix+'?video=1',{waitUntil:'domcontentloaded',timeout:120000});
  const sel='iframe[data-call-video-frame]', locator=seed.frameLocator(sel);
  const seedFrame=await seed.locator(sel).first().elementHandle({timeout:30000}).then(el=>el.contentFrame());
  assert.ok(seedFrame,'warm seed never loaded the actual Video iframe');
  await locator.getByRole('button',{name:'Відповісти'}).tap({timeout:30000});
  await seedFrame.waitForFunction(ready,{},{timeout:90000});
  log('warm-seed-connected',{bytes:cache.bytes,requests:cache.requests,elapsedMs:Math.round(performance.now()-start)});
  const warmReady=await seedFrame.waitForFunction(()=>{const c=document.querySelector('#call');
    return c?.dataset.cache==='ready'&&c?.dataset.voiceCache==='ready'&&!!navigator.serviceWorker?.controller;},{},{timeout:120000}).then(()=>true,()=>false);
  const cacheState=await seedFrame.evaluate(()=>{const c=document.querySelector('#call');return {media:c?.dataset.cache??null,voice:c?.dataset.voiceCache??null,workerControlled:!!navigator.serviceWorker?.controller};});
  seedReceipt={warmReady,cacheState,seedMs:Math.round(performance.now()-start),...shaperNet,bytes:cache.bytes,requests:cache.requests};
  // Keep the one browser page/context alive (WPE has restrictive multi-page
  // behavior), and change the shaper before the actual timed navigation.
  shaperNet=net;permittedAt=performance.now();
  log('warm-seeded',seedReceipt);
  assert.ok(warmReady,'warm seed did not finish signed app/media and voice caches');
 }
 page.on('framedetached',fr=>{if(fr.url().includes('/video-mode/'))log('video-iframe-detached',{atMs:attemptStart===null?null:Math.round(performance.now()-attemptStart)});});
 const setupStart=performance.now();attemptStart=setupStart;
 const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'video-mode/preview.js',{timeout:240000});response.catch(()=>{});
 await page.goto(origin+prefix+'?video=1',{waitUntil:'domcontentloaded',timeout:240000});
 const load=await response;
 assert.equal(load.status(),200);
 assert.equal((await load.allHeaders())['x-soak-sha256'],fixture.files['video-mode/preview.js'],'shaped response must match startup-verified exact iframe bytes');
 log('preview-response-headers',{status:load.status(),expectedSha:fixture.files['video-mode/preview.js'],elapsedMs:Math.round(performance.now()-setupStart)});
 const sel='iframe[data-call-video-frame]', iframe=page.frameLocator(sel);
 frame=await page.locator(sel).first().elementHandle({timeout:17000}).then(el=>el.contentFrame());assert.ok(frame);
 await frame.evaluate(()=>{
  const state={segments:[],events:[],samples:0,visibleSamples:0,qualitySamples:0,legacySamples:0,missSamples:0,window:null};
  const previous=new Map(), ids=new WeakMap();let uid=0,lastState='';
  const get=video=>{
   try{
    if(typeof video.getVideoPlaybackQuality==='function'){
     const q=video.getVideoPlaybackQuality();
     if(Number.isFinite(q.totalVideoFrames)&&Number.isFinite(q.droppedVideoFrames)&&q.totalVideoFrames>=0&&q.droppedVideoFrames>=0)return {total:q.totalVideoFrames,drop:q.droppedVideoFrames,metric:'getVideoPlaybackQuality'};
    }
   }catch{}
   if(Number.isFinite(video.webkitDecodedFrameCount)&&Number.isFinite(video.webkitDroppedFrameCount))return {total:video.webkitDecodedFrameCount,drop:video.webkitDroppedFrameCount,metric:'webkitDecodedFrameCount denominator'};
   return null;
  };
  const sample=()=>{
   if(!state.window||state.window.to!==undefined)return;
   const now=performance.now(), c=document.querySelector('#call');state.samples++;
   const snapshot=[c?.dataset.clip,c?.dataset.audio,c?.dataset.screen,c?.dataset.motionSource].join('/');
   if(snapshot!==lastState){state.events.push({at:now,kind:'state',snapshot});lastState=snapshot;}
   for(const v of c?.querySelectorAll('video.film')||[]){
    if(!ids.has(v))ids.set(v,++uid);const id=ids.get(v);
    const visible=v.dataset.front==='true'&&v.videoWidth>0&&Number(getComputedStyle(v).opacity)>0.01;
    const source=v.currentSrc||v.src;
    const q=get(v), prior=previous.get(id);
    if(visible){state.visibleSamples++;if(!q)state.missSamples++;else if(q.metric==='getVideoPlaybackQuality')state.qualitySamples++;else state.legacySamples++;}
    if(!q||!source){previous.delete(id);continue;}
    const reset=!prior||prior.source!==source||prior.metric!==q.metric||prior.total>q.total||prior.drop>q.drop;
    if(reset||visible!==prior?.visible){
     const segment={id,sourceNumber:state.segments.length+1,sourceType:source.startsWith('blob:')?'blob':new URL(source,location.href).pathname.split('/').pop(),
       startTotal:q.total,startDropped:q.drop,endTotal:q.total,endDropped:q.drop,visible,metric:q.metric,at:now,endAt:now};
     state.segments.push(segment);previous.set(id,{...q,source,visible,segment});
    }else{
     prior.segment.endTotal=q.total;prior.segment.endDropped=q.drop;prior.segment.endAt=now;
     previous.set(id,{...q,source,visible,segment:prior.segment});
    }
   }
  };
  document.addEventListener('ended',event=>{const c=document.querySelector('#call');
   if(state.window&&state.window.to===undefined&&event.target instanceof HTMLVideoElement&&event.target.matches('video.film'))state.events.push({at:performance.now(),kind:'film-ended',clip:c?.dataset.clip,audio:c?.dataset.audio});
  },true);
  const c=document.querySelector('#call');
  new MutationObserver(sample).observe(c,{attributes:true,attributeFilter:['data-clip','data-audio','data-screen','data-motion-source']});
  setInterval(sample,200);
  window.soak={state,sample};
 });
 await iframe.getByRole('button',{name:'Відповісти'}).tap({timeout:30000});
 await frame.waitForFunction(ready,{},{timeout:240000});
 t0=performance.now();end=t0+seconds*1000;
 const frameClock=await frame.evaluate(ms=>{
  window.soak.state.window={from:performance.now(),duration:ms};
  window.soak.sample();
  setTimeout(()=>{window.soak.sample();window.soak.state.window.to=performance.now();},ms);
  return window.soak.state.window.from;
 },seconds*1000);
 connectedNetwork={bytes:cache.bytes,requests:cache.requests};
 log('connected',{...connectedNetwork,coldSetupMs:Math.round(t0-setupStart),frameClock,profile,mobileViewport:devices[profile].viewport});
 memoryFlight=recordMemory('start').catch(error=>log('memory-error',{error:String(error)}));
 memoryTimer=setInterval(()=>{if(!memoryFlight){memoryFlight=recordMemory('periodic').catch(error=>log('memory-error',{error:String(error)})).finally(()=>memoryFlight=null);}},15000);
 memoryFlight.finally(()=>memoryFlight=null);
 let pos=0, probeCursor=0;
 while(performance.now()<end-17_000){
  const target=t0+2500+pos*11800;
  if(target>end-17_000)break;
  await settle(Math.max(0,target-performance.now()));
  if(performance.now()>=end-17_000)break;
  const [text,nominal]=lines[pos%lines.length]; const started=performance.now();
  const turn={i:pos+1,nominal,atMs:Math.round(started-t0),networkBytesBefore:cache.bytes,networkRequestsBefore:cache.requests,visible:false,returned:false};turns.push(turn);pos++;
  log('turn-start',turn);
  try{
   turn.phase='await-listen';
   await frame.waitForFunction(ready,{},{timeout:12000});
   turn.phase='compose';
   const composer=iframe.getByRole('textbox',{name:'Твоя репліка'});
   const writeButton=iframe.getByRole('button',{name:'Написати',exact:true});
   if(!await composer.isVisible()){
    if(!await writeButton.isVisible())await iframe.locator('#surface').tap({timeout:4000});
    await writeButton.tap({timeout:4000});
   }
   await composer.fill(text,{timeout:4000});
   const before=await bounded(frame.evaluate(()=>performance.now()));
   await iframe.getByRole('button',{name:'Надіслати',exact:true}).tap({timeout:4000});
   turn.phase='await-reaction';
   await frame.waitForFunction(i=>window.reactionProbeRows?.length>i,probeCursor,{timeout:16000});
   const r=await bounded(frame.evaluate(i=>window.reactionProbeRows[i],probeCursor++));
   turn.reaction=r.clip; turn.portrait=r.portrait; turn.status=r.status;
   turn.visible=r.status==='visible'&&Number.isFinite(r.ms);
   turn.visualMs=turn.visible?r.ms:null;
   turn.frameSignalAt=r.signalAt;turn.firstSpeechDispatchMs=r.firstSpeechDispatchMs??null;
   turn.warm=!!r.warmedFrame;turn.audioState=r.audioState??null;
   turn.cacheState=await bounded(frame.evaluate(()=>{const c=document.querySelector('#call');return {media:c?.dataset.cache??null,voice:c?.dataset.voiceCache??null,workerControlled:!!navigator.serviceWorker?.controller,reply:c?.dataset.reply??null};}));
   const event=await bounded(frame.evaluate(({before,at})=>window.soak.state.events.findLast(e=>e.kind==='film-ended'&&e.audio==='playing'&&e.at>=before&&e.at<=at+100),{before,at:r.signalAt}));
   turn.speechEndFilmToFrameMs=turn.visible&&event&&Number.isFinite(r.visibleAt)?r.visibleAt-event.at:null;
   const remaining=Math.max(1,Math.min(4500,end-performance.now()+1000));
   turn.phase='return-listen';
   await frame.waitForFunction(ready,{},{timeout:remaining});
   turn.returned=true;turn.returnMs=await bounded(frame.evaluate(at=>performance.now()-at,r.signalAt));
   turn.stuck=turn.returnMs>4000;
   turn.phase='completed';
   turn.valid=r.portrait===portrait&&r.audioState==='playing'&&r.clip===nominal&&r.signalAt>=before;
  }catch(error){
   turn.error=String(error).slice(0,350);turn.stuck=true;
   const detail=await bounded(frame.evaluate(()=>{
    const c=document.querySelector('#call');
    const v=c?.querySelector('video.film[data-front="true"]');
    return {cursor:window.reactionProbeRows?.length,screen:c?.dataset.screen,clip:c?.dataset.clip,
      audio:c?.dataset.audio,reply:c?.dataset.reply,cache:c?.dataset.cache,voice:c?.dataset.voiceCache,
      visible:Number(v?getComputedStyle(v).opacity:0),state:v?.readyState,paused:v?.paused,at:v?.currentTime};
   })).catch(()=>null);
   if(detail){turn.failureState=detail;probeCursor=detail.cursor??probeCursor;}
  }
  turn.networkBytesAfter=cache.bytes;turn.networkRequestsAfter=cache.requests;
  log('turn-end',turn);
  if(crashAt!==null||/Target crashed|Target page, context or browser has been closed/.test(turn.error||'')){
   crashAt??=performance.now();throw Error('Video renderer terminated before completing the call');
  }
 }
 await settle(Math.max(0,end-performance.now()));
 await frame.waitForFunction(()=>window.soak.state.window.to!==undefined,{},{timeout:2000});
} catch(error){
 gateError=String(error);
 const atMs=attemptStart===null?null:Math.round(performance.now()-attemptStart);
 const outer=page?await bounded(page.evaluate(()=>({frame:!!document.querySelector('iframe[data-call-video-frame]'),videoReady:document.querySelector('[data-call-video-ready]')?.getAttribute('data-call-video-ready')??null,
   callScreen:document.querySelector('[data-call-screen]')?.getAttribute('data-call-screen')??null}))).catch(()=>null):null;
 log('fatal',{error:gateError,atMs,outer});
 // If the app never connects, still preserve a 600s attempted observation,
 // never report it as a connected Video call or synthesize missing audio.
 if(seconds===600&&attemptStart!==null&&t0===null&&process.env.REACTION_OBSERVE_FAILED!=='0'){
  await settle(Math.max(0,attemptStart+seconds*1000-performance.now()));
  attemptElapsed=Math.round(performance.now()-attemptStart);
  log('failed-full-observation',{attemptElapsed,outer});
 }
}
finally{
 clearInterval(memoryTimer);
 await memoryFlight;
 if(t0!==null&&crashAt===null)try{await recordMemory('end');}catch(error){log('memory-error',{error:String(error)});}
 const local=frame&&t0!==null?await bounded(frame.evaluate(()=>{window.soak.sample();window.soak.state.window.to??=performance.now();return window.soak.state;})).catch(()=>null):null;
 if(local)await fs.writeFile(path.join(out,'browser-counters.json'),JSON.stringify(local,null,2)+'\n');
 const elapsed=t0===null?null:Math.round(performance.now()-t0);
 const measuredWindow=local?local.window.to-local.window.from:null;
 const percentile=values=>values.length?Math.round(values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]*10)/10:null;
 const byWindow=(name,a,b)=>{
   const rows=turns.filter(r=>r.atMs>=a&&r.atMs<b), valid=rows.filter(r=>r.visible&&r.valid);
   return {name,count:rows.length,visible:valid.length,missing:rows.length-valid.length,visibleOnlyP95:percentile(valid.map(r=>r.visualMs)),
    p95:percentile(rows.map(r=>r.visible&&r.valid?r.visualMs:Infinity))??null,
    speechFilmEndP95:percentile(valid.map(r=>r.speechEndFilmToFrameMs).filter(Number.isFinite)),
    speechFilmEndSamples:valid.filter(r=>Number.isFinite(r.speechEndFilmToFrameMs)).length,
    predecoded:valid.filter(r=>r.warm).length,mediaCacheReady:rows.filter(r=>r.cacheState?.media==='ready').length};
 };
 const windows=[byWindow('early first third',0,seconds*1000/3),byWindow('late last third',seconds*1000*2/3,seconds*1000),byWindow('whole call',0,seconds*1000)];
 for(const w of windows)if(!Number.isFinite(w.p95))w.p95=null;
 const frames={};
 if(local)for(const s of local.segments){if(!s.visible)continue;const f=frames[s.metric]??={segments:0,total:0,dropped:0};f.segments++;f.total+=s.endTotal-s.startTotal;f.dropped+=s.endDropped-s.startDropped;}
 const m0=mem.find(r=>r.slot==='start'&&Number.isFinite(r.bytes)&&r.measured===r.processes);
 const m1=mem.findLast(r=>r.slot==='end'&&Number.isFinite(r.bytes)&&r.measured===r.processes);
 const mb=m0&&m1?(m1.bytes-m0.bytes)/1e6:null;
 const readyTurn=turns.find(r=>r.cacheState?.voice==='ready');
 const readyMemory=readyTurn?mem.find(r=>Number.isFinite(r.bytes)&&r.measured===r.processes&&r.elapsedMs>=readyTurn.atMs):null;
 const mPeak=m0?Math.max(...mem.filter(r=>Number.isFinite(r.bytes)&&r.measured===r.processes).map(r=>r.bytes)):null;
 const peakGrowth=m0&&mPeak!==null?(mPeak-m0.bytes)/1e6:null;
 const stuck=turns.filter(r=>r.stuck).length;
 const controlFailures=turns.filter(r=>r.stuck&&r.phase==='compose').length;
 const unreturned=turns.filter(r=>r.stuck&&r.phase==='return-listen').length;
 const reactionTimeouts=turns.filter(r=>r.stuck&&r.phase==='await-reaction').length;
 const pass=!warm&&seconds===600&&elapsed>=600000&&measuredWindow!==null&&measuredWindow>=600000&&!gateError&&!stuck&&!jsErrors.length&&!external.size&&windows.every(w=>w.count>0&&w.missing===0&&w.p95!==null&&w.p95<=300)&&mb!==null&&mb<=50&&Object.values(frames).some(f=>f.total>0);
 const networkDuringCall=t0===null?null:wire.filter(([at])=>at>=t0&&at<=t0+seconds*1000);
 const duringBytes=networkDuringCall?.reduce((sum,[,n])=>sum+n,0)??null;
 const duringWireMs=networkDuringCall?.length>1?networkDuringCall.at(-1)[0]-networkDuringCall[0][0]:null;
 const summary={fixture,engine,browserVersion:browser?.version(),profile,network,cacheProfile:warm?'warm-cache diagnostic':'cold',seedReceipt,attemptElapsedMs:attemptElapsed,connectedBeforeCrashMs:crashAt!==null&&t0!==null?Math.round(crashAt-t0):null,seconds,peakWithin50MB:peakGrowth!==null&&peakGrowth<=50,viewport:devices[profile].viewport,portrait,connectionWindowMs:measuredWindow===null?null:Math.round(measuredWindow),elapsedMs:elapsed,gateError,pass,
   windows,stuck,controlFailures,unreturned,reactionTimeouts,turns:turns.length,measurements:mem,net:{...net,scope:'per-cell aggregate HTTP response shaping, all loopback requests incl. service-worker misses; cached hits unshaped; no uplink payload',...cache,elapsedFromServerMs:Math.round(performance.now()-rateEpoch),bytesBeforeConnected:connectedNetwork?.bytes??null,requestsBeforeConnected:connectedNetwork?.requests??null,paths:cache.paths.size,duringBytes,duringWireMs,duringRateMbit:duringWireMs>0?Number((duringBytes*8/(duringWireMs*1000)).toFixed(3)):null,wireActiveAverageMbit:cache.firstWriteMs!==null&&cache.lastWriteMs>cache.firstWriteMs?Math.round(cache.bytes*8/(cache.lastWriteMs-cache.firstWriteMs)/1000*1000)/1000:null},external:[...external],jsErrors,
   frames,videoCounterCoverage:local?{samples:local.samples,visibleSamples:local.visibleSamples,qualitySamples:local.qualitySamples,legacySamples:local.legacySamples,missingSamples:local.missSamples}:null,
   memory:{metric:m0?.metric??null,startBytes:m0?.bytes??null,endBytes:m1?.bytes??null,peakBytes:mPeak,deltaMB:mb,peakGrowthMB:peakGrowth,
     readyTurnAtMs:readyTurn?.atMs??null,firstSampleAfterVoiceReady:readyMemory??null,completeSamples:mem.filter(r=>Number.isFinite(r.bytes)&&r.measured===r.processes).length}};
 await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
 log('summary',{pass,stuck,windows,memory:summary.memory,frames,elapsedMs:elapsed,gateError});
 console.log(JSON.stringify({profile,network,engine,out,pass,stuck,windows,memory:summary.memory,frames,elapsedMs:elapsed,gateError}));
 await context?.close();await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
 if(gateError)process.exitCode=2;
}
