import http from 'node:http';
import fs from 'node:fs/promises';
import {appendFileSync,createReadStream} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {devices,webkit} from 'playwright';

const [profile,rootDir,outDir,mode='release']=process.argv.slice(2);
const seconds=mode==='release'?1200:mode==='preflight'?150:NaN;
assert.ok(seconds&&outDir&&['iPhone 13','iPhone SE'].includes(profile));
const portrait=profile==='iPhone 13'?'mira-1':'marko-1';
const dimensions=profile==='iPhone 13'?{width:720,height:1280}:{width:540,height:960};
const root=resolve(rootDir),out=resolve(outDir),prefix='/ai-companion-game/';
await fs.mkdir(out,{recursive:true});
const log=(event,data={})=>appendFileSync(resolve(out,'events.ndjson'),JSON.stringify({event,utc:new Date().toISOString(),...data})+'\n');
const digest=async name=>createHash('sha256').update(await fs.readFile(resolve(root,'video-mode',name))).digest('hex');
const [previewHash,wasmHash]=await Promise.all([digest('preview.js'),digest('h264-packed-core.wasm')]);
const network={rttMs:70,mbps:12};
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.svg':'image/svg+xml','.glb':'model/gltf-binary','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const wire={requests:0,bytes:0,modelRequests:[],httpErrors:0};let nextSend=0;
const server=http.createServer(async(req,res)=>{
 let stream;
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const filename=resolve(root,decodeURIComponent(pathname.slice(prefix.length))+(pathname.endsWith('/')?'index.html':''));
  if(!['GET','HEAD'].includes(req.method)||!pathname.startsWith(prefix)||!filename.startsWith(root+sep)){res.writeHead(404).end();return;}
  const st=await fs.stat(filename);if(!st.isFile()){res.writeHead(404).end();return;}
  wire.requests++;
  if(/\/voice\/.*\.(onnx|wasm)$/.test(pathname))wire.modelRequests.push(pathname);
  let start=0,end=st.size-1,status=200;
  const range=req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if(range){
   if(range[1]){start=+range[1];if(range[2])end=Math.min(end,+range[2]);}
   else if(range[2])start=Math.max(0,st.size-Number(range[2]));
   if(start>end||start<0){res.writeHead(416,{'content-range':'bytes */'+st.size}).end();return;}
   status=206;
  }
  await delay(network.rttMs);
  if(res.destroyed)return;
  res.writeHead(status,{'content-type':types[extname(filename)]??'application/octet-stream','accept-ranges':'bytes','content-length':Math.max(0,end-start+1),...(status===206?{'content-range':`bytes ${start}-${end}/${st.size}`}:{})});
  if(req.method==='HEAD'||end<start){res.end();return;}
  stream=createReadStream(filename,{start,end,highWaterMark:16384});
  for await(const bytes of stream){
   nextSend=Math.max(nextSend,performance.now())+bytes.length/(network.mbps*125);
   await delay(Math.max(0,nextSend-performance.now()));
   if(res.destroyed)break;wire.bytes+=bytes.length;
   if(!res.write(bytes))await new Promise(r=>{const done=()=>{res.off('close',done);res.off('drain',done);r();};res.once('close',done);res.once('drain',done);});
  }
  if(!res.destroyed)res.end();
 }catch(e){if(!res.headersSent&&!res.destroyed)res.writeHead(e.code==='ENOENT'?404:500).end();else if(!res.destroyed)res.destroy();if(e.code!=='ENOENT')wire.httpErrors++;}
 finally{stream?.destroy();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+prefix+'?video=1';
let browser,context,page,frame,t0=null,endClock=null,firstClock=null,crashes=0,ended=false,failed=null,memoryBusy=null,timer;
const mem=[],turns=[],pageErrors=[],decoderRecoveries=[],decoderFallbacks=[];
async function capture(slot){
 const ids=(await fs.readdir('/proc')).filter(x=>/^\d+$/.test(x));
 const tree=new Map();
 await Promise.all(ids.map(async id=>{const raw=await fs.readFile('/proc/'+id+'/stat','utf8').catch(()=>null);
  const a=raw?.match(/^\d+ \((.*)\) [A-Z] (\d+)/);if(a)tree.set(+id,{pid:+id,comm:a[1],ppid:+a[2]});}));
 const found=new Set([process.pid]);
 for(let changed=true;changed;){changed=false;for(const p of tree.values())if(found.has(p.ppid)&&!found.has(p.pid)){found.add(p.pid);changed=true;}}
 found.delete(process.pid);
 const processRows=[];
 for(const id of found){
  const txt=await fs.readFile('/proc/'+id+'/smaps_rollup','utf8').catch(()=>null);
  const p=txt?.match(/^Pss:\s+(\d+) kB$/m);
  processRows.push({...tree.get(id),pssB:p?Number(p[1])*1024:null});
 }
 const pssB=processRows.length&&processRows.every(x=>Number.isFinite(x.pssB))?processRows.reduce((x,p)=>x+p.pssB,0):null;
 const hostText=await fs.readFile('/proc/meminfo','utf8').catch(()=>null);
 const host=Object.fromEntries([...hostText?.matchAll(/^(MemAvailable|SwapTotal|SwapFree):\s+(\d+) kB$/gm)??[]].map(m=>[m[1],Number(m[2])*1024]));
 const row={slot,atMs:t0===null?null:Math.round(performance.now()-t0),pssB,processRows,host};
 mem.push(row);log('pss',row);return row;
}

const workload=JSON.parse(await fs.readFile(new URL('./workload.json',import.meta.url),'utf8'))[portrait];
assert.equal(workload.length,44);
const nTurns=seconds===1200?44:5;
log('setup',{profile,portrait,previewHash,wasmHash,network,dimensions,seconds,cold:true});
const isListening=({width,height})=>{const c=document.querySelector('#call');
 const v=c?.querySelector('.film[data-front=true][data-ready=true]');
 return c?.dataset.screen==='active'&&c?.dataset.packVersion==='4'&&c?.dataset.videoResolution===`${width}x${height}`&&c?.dataset.clip==='listen'&&c?.dataset.audio==='idle'&&v?.videoWidth===width&&v?.videoHeight===height&&v?.dataset.renderer==='h264-wasm'&&v?.readyState>=2&&!v.paused;};
try{
 browser=await webkit.launch({executablePath:process.env.VIDEO_MODE_WEBKIT_EXECUTABLE});
 browser.on('disconnected',()=>{if(!ended){crashes++;log('disconnected');}});
 context=await browser.newContext({...devices[profile],locale:'uk-UA'});
 await context.addInitScript(({prefix,portrait})=>{
  if(!location.pathname.startsWith(prefix))return;
  Date.prototype.getHours=()=>12;
  if(!location.pathname.endsWith('/video-mode/')){
   const gender=portrait.startsWith('mira')?'female':'male';
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
   localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'',male:'',[gender]:portrait}}));
   localStorage.setItem('tykho:call-memory-browser','off');
   return;
  }
  window.soakQA={pcm:[],voices:[],submitAt:null,lapses:0,windowStart:null,windowEnd:null,staleSamples:0};
  addEventListener('submit',e=>{if(e.isTrusted&&e.target.id==='say')window.soakQA.submitAt=performance.now();},true);
  class Speech extends EventTarget{
   getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
   speak(u){if(u.volume>0)window.soakQA.voices.push({now:performance.now()});setTimeout(()=>u.onstart?.(),0);setTimeout(()=>u.onend?.(),350);}
   cancel(){}
  }
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new Speech()});
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
  const play=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...args){
   const value=play.apply(this,args);
   if(this.buffer&&this.buffer.duration>.15){const c=document.querySelector('#call');
    const v=c?.querySelector('.film[data-front=true]');
    window.soakQA.pcm.push({now:performance.now(),length:this.buffer.length,rate:this.buffer.sampleRate,id:c?.dataset.clip,width:v?.videoWidth??null,height:v?.videoHeight??null,renderer:v?.dataset.renderer??null,codec:c?.dataset.audioCodec??null,heap:Number(v?.dataset.decoderHeap)||null});}
   return value;
  };
  let t=0,last=null,lastSrc=null,stale=0;
  setInterval(()=>{
   const c=document.querySelector('#call'),qa=window.soakQA;
   if(qa.windowStart===null||qa.windowEnd!==null)return;
   if(c?.dataset.screen!=='active')qa.lapses++;
   const v=c?.querySelector('.film[data-front=true][data-ready=true]');
   if(v&&!v.paused){const same=v.currentSrc===lastSrc;
    if(same&&v.currentTime===last)stale++;else stale=0;
    if(stale>=4)qa.staleSamples++;
    last=v.currentTime;lastSrc=v.currentSrc;
   }else{stale=0;last=lastSrc=null;}
   t++;
  },350);
 },{prefix,portrait});
 page=await context.newPage();
 page.on('crash',()=>{crashes++;log('crash');});
 page.on('pageerror',err=>{pageErrors.push(String(err));log('pageError',{message:String(err)});});
 page.on('console',m=>{if(m.text().startsWith('Packed video decoder quarantined')){decoderRecoveries.push(m.text());log('decoder-recovery',{message:m.text()});} else if(m.text().startsWith('WASM player fallback')){decoderFallbacks.push(m.text());log('decoder-fallback',{message:m.text()});}});
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
 assert.ok(res?.ok());
 const iframe=page.frameLocator('iframe[data-call-video-frame]');
 frame=await page.locator('iframe[data-call-video-frame]').first().elementHandle({timeout:30000}).then(el=>el.contentFrame());
 assert.ok(frame);
 await iframe.getByRole('button',{name:'Відповісти'}).tap({timeout:30000});
 await frame.waitForFunction(isListening,dimensions,{timeout:35000});
 t0=performance.now();
 firstClock=await frame.evaluate(()=>window.soakQA.windowStart=performance.now());
 await capture('ready');
 log('ready',{firstClock,portrait});
 timer=setInterval(()=>{if(!memoryBusy)memoryBusy=capture('periodic').finally(()=>memoryBusy=null);},5000);
 const b=name=>iframe.getByRole('button',{name,exact:true});
 const tries=async(pos,target)=>{
  const entry=workload[pos];
  const row={i:pos+1,expected:entry.expected,expectedClip:entry.id,atMs:Math.round(performance.now()-t0),offsetMs:Math.round(target-t0)};
  turns.push(row);log('submit',row);
  await frame.waitForFunction(isListening,dimensions,{timeout:5000});
  if(!await b('Написати').isVisible())await iframe.locator('#surface').tap({timeout:4000});
  await b('Написати').tap({timeout:4000});
  const input=iframe.getByRole('textbox',{name:'Твоя репліка'});
  await input.fill(entry.text,{timeout:4000});
  assert.equal(await input.inputValue(),entry.text);
  const start=await frame.evaluate(()=>performance.now());
  await input.press('Enter',{timeout:4000});
  await frame.waitForFunction(start=>{const s=window.soakQA;return s.pcm.some(p=>p.now>start)||s.voices.some(p=>p.now>start);},start,{timeout:5000});
  const receipt=await frame.evaluate(start=>{const s=window.soakQA;return {clip:document.querySelector('#call')?.dataset.clip,submit:s.submitAt,pcm:s.pcm.filter(x=>x.now>start),voices:s.voices.filter(x=>x.now>start)};},start);
  row.actual=receipt.pcm.length?'aac':'system-fixture';row.actualClip=receipt.pcm[0]?.id??null;row.timeMs=(receipt.pcm[0]??receipt.voices[0]).now-receipt.submit;
  row.ok=row.actual===row.expected&&(row.actual==='system-fixture'||receipt.pcm[0].width===dimensions.width&&receipt.pcm[0].height===dimensions.height&&receipt.pcm[0].id===entry.id&&receipt.pcm[0].renderer==='h264-wasm'&&receipt.pcm[0].codec==='aac-wasm'&&receipt.pcm[0].heap>0&&receipt.pcm[0].heap<=33554432);
  await frame.waitForFunction(isListening,dimensions,{timeout:17000});
  row.returned=true;log('turn',row);
 };
 for(let i=0;i<nTurns;i++){
  const target=t0+(seconds===1200?35000:8000)+25800*i;
  await delay(Math.max(0,target-performance.now()));
  try{await tries(i,target);}catch(e){const row=turns.at(-1);row.error=String(e).slice(0,300);log('turn-failed',row);if(crashes)throw e;}
 }
 await delay(Math.max(0,t0+seconds*1000+120-performance.now()));
 await frame.waitForFunction(isListening,dimensions,{timeout:5000});
 endClock=await frame.evaluate(()=>window.soakQA.windowEnd=performance.now());
 await capture('end');
 await page.screenshot({path:resolve(out,'end.png'),scale:'css',timeout:5000});
 const inside=await frame.evaluate(()=>window.soakQA);
 log('video-health',{lapses:inside.lapses,staleSamples:inside.staleSamples,bodyClockMs:endClock-firstClock});
 if(inside.lapses||inside.staleSamples)failed='Continuous Video playback lacked health samples';
}catch(e){
 failed=String(e);log('fatal',{error:failed});
 const state=await frame?.evaluate(()=>({call:{...document.querySelector('#call')?.dataset},window:[innerWidth,innerHeight],
  screen:[screen.width,screen.height],parentScreen:[parent.screen.width,parent.screen.height],dpr:devicePixelRatio,
  films:[...document.querySelectorAll('.film')].map(v=>({tag:v.tagName,width:v.videoWidth,height:v.videoHeight,
   readyState:v.readyState,paused:v.paused,...v.dataset}))})).catch(()=>null);
 if(state)log('fatal-media-state',state);
}
finally{
 ended=true;clearInterval(timer);await memoryBusy;
 const start=mem.find(x=>x.slot==='ready')?.pssB??null,last=mem.find(x=>x.slot==='end')?.pssB??null;
 const peak=Math.max(0,...mem.map(x=>x.pssB??0));
 const growthMB=Number.isFinite(start)&&Number.isFinite(last)?(last-start)/1e6:null;
 const peakGrowthMB=Number.isFinite(start)&&peak?(peak-start)/1e6:null;
 const connectedMs=firstClock!==null&&endClock!==null?endClock-firstClock:null;
 const report={profile,portrait,engine:'WebKit/WPE '+browser?.version(),physicalDevice:false,network,seconds,cold:true,previewHash,wasmHash,dimensions,connectedMs,crashes,failed,pageErrors,decoderRecoveries,decoderFallbacks,
  turns:turns.length,verifiedTurns:turns.filter(x=>x.ok&&x.returned).length,verifiedAAC:turns.filter(x=>x.ok&&x.returned&&x.actual==='aac').length,
  verifiedMockSystem:turns.filter(x=>x.ok&&x.returned&&x.actual==='system-fixture').length,modelRequests:wire.modelRequests.length,
  start,peak,last,growthMB,peakGrowthMB,mem,turnRows:turns,pass:seconds===1200&&connectedMs>=1_200_000&&crashes===0&&!failed&&!pageErrors.length&&!decoderRecoveries.length&&!decoderFallbacks.length&&turns.length===44&&turns.every(x=>x.ok&&x.returned)&&growthMB!==null&&growthMB<=30&&!wire.modelRequests.length};
 await fs.writeFile(resolve(out,'receipt.json'),JSON.stringify(report,null,2)+'\n');
 const {mem:_mem,turnRows:_rows,...headline}=report;console.log(JSON.stringify(headline));
 await context?.close().catch(()=>{});await browser?.close().catch(()=>{});
 server.closeAllConnections();server.close();
}
