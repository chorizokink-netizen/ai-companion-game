// Reproducible isolated before/after loader benchmark on the exact same
// signed 540p review clips. Not the full (not-yet-valid) heroine master/game.
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
const require=createRequire(import.meta.url);
const {chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'@playwright/test');
const [profile,mode,outArg]=process.argv.slice(2);
if(!['iPhone SE','iPhone 13'].includes(profile)||!['before','after'].includes(mode)||!outArg)throw Error('profile, before|after, output required');
const output=resolve(outArg);await mkdir(output,{recursive:true});
const manifest=JSON.parse(await readFile('status/review/inal-clips-light/phone-media.json'));
const clips=manifest.phoneMedia.clips;const media=new Map();
for(const f of [...clips,...manifest.phoneMedia.posters]){
 const bytes=await readFile(f.path);if(bytes.length!==f.bytes||createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw Error('Signed input mismatch: '+f.path);
 media.set('/'+f.path,{path:f.path,type:f.path.endsWith('.mp4')?'video/mp4':'image/jpeg',bytes:f.bytes});
}
const initial=clips.find(x=>x.path.includes('listen-review'));
const poster=initial.path.replace(/\.mp4$/,'.jpg');
const rows=clips.map(x=>({id:x.path.split('/').at(-1).replace(/\.mp4$/,''),url:'/'+x.path,bytes:x.bytes,sha256:x.sha256,durationMs:x.duration*1000}));
const moduleFiles=new Set(['/preview/neural/native-540-player.mjs','/preview/neural/h264-track.mjs','/preview/neural/mp4-track-table.mjs','/src/ai/neural-pack-player.js']);
const html=`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#221f1c}video,img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}video{opacity:0}video[data-ready=true]{opacity:1}video[data-front=true]{z-index:2}img[hidden]{display:none}#start{position:absolute;bottom:16px;z-index:3;left:8px;min-height:44px}</style>
<img id=poster hidden alt=""><video playsinline muted></video>${mode==='before'?'<video playsinline muted></video>':''}<button id=start>Почати</button><script type=module>
import {createNative540Player} from '/preview/neural/native-540-player.mjs';
import {createNeuralPackPlayer} from '/src/ai/neural-pack-player.js';
const vs=[...document.querySelectorAll('video')], poster=document.getElementById('poster'), btn=document.getElementById('start');
let recorder, player, frames, current, blobMap=new Map(), attachCount=0,maxAttached=0,posterVisibleDuringVideo=false,maxWidth=0,maxHeight=0,measureId;
const inspect=()=>{let n=vs.filter(v=>v.getAttribute('src')).length;maxAttached=Math.max(n,maxAttached);if(vs.some(v=>v.dataset.ready==='true'&&v.dataset.front==='true')&&!poster.hidden)posterVisibleDuringVideo=true;};
const observe=(v,now,meta)=>{if(!frames||!meta)return;frames.push({now,presented:meta.presentedFrames,mediaTime:meta.mediaTime});maxWidth=Math.max(maxWidth,v.videoWidth);maxHeight=Math.max(maxHeight,v.videoHeight);inspect();};
if('${mode}'==='after')player=createNative540Player(vs[0],{poster,onPresented:observe});
else player=createNeuralPackPlayer(vs,{});
async function loadOld(row){
 if(!blobMap.has(row.url)){
 const r=await fetch(row.url);const data=await r.arrayBuffer();
 const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');if(h!==row.sha256||data.byteLength!==row.bytes)throw Error('hash');
 blobMap.set(row.url,URL.createObjectURL(new Blob([data],{type:'video/mp4'})));
 }
 return {...row,url:blobMap.get(row.url)};
}
function scan(v){
 if(!current)return;
 measureId=v.requestVideoFrameCallback((now,meta)=>{observe(v,now,meta);scan(v);});
}
window.begin=()=>{poster.src='${'/'+poster}';poster.hidden=false;btn.hidden=true;return true};
btn.onclick=()=>window.begin();
window.runClip=async row=>{
 frames=[];current=null;const start=performance.now();
 const input='${mode}'==='before'?await loadOld(row):row;
 let started=false,quality=null;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{player.reset();reject(Error('watchdog '+row.id));},12000);
  const done=(error)=>{clearTimeout(timer);if(current&&measureId!=null)current.cancelVideoFrameCallback(measureId);current=null;
   if(error)return reject(Error(error));const data=frames;frames=null;
   const first=data[0],last=data.at(-1),elapsed=last?.now-first?.now,presentedFPS=elapsed>0?(last.presented-first.presented)*1000/elapsed:0;
   resolve({id:row.id,started,callbacks:data.length,presentedFPS,elapsed,wallMs:performance.now()-start,frameDelta:last?.presented-first?.presented,uniqueMediaTimes:new Set(data.map(x=>x.mediaTime)).size,quality,width:maxWidth,height:maxHeight});
  };
  if(!player.show(input,{onStart(v){started=true;current=v;if('${mode}'==='before')scan(v);},onEnd(){quality=current?.getVideoPlaybackQuality?.();done();},onFail(e){done(e?.reason||'failed '+row.id)}}))done('show false');
 });
};
window.metrics=()=>({attached:vs.filter(v=>v.getAttribute('src')).length,maxAttached,posterVisibleDuringVideo,maxWidth,maxHeight,videoCount:vs.length,canvasCount:document.querySelectorAll('canvas').length,preloads:vs.map(v=>v.preload),blobMap:blobMap.size});
window.cleanup=()=>{player.reset();for(const url of blobMap.values())URL.revokeObjectURL(url);blobMap.clear();return window.metrics()};
window.ready=true;
</script>`;
let requests=[];
const server=createServer(async(req,res)=>{
 try{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'}).end(html);return;}
 if(moduleFiles.has(path)){res.writeHead(200,{'Content-Type':'text/javascript'}).end(await readFile(path.slice(1)));return;}
 const row=media.get(path);if(!row){res.writeHead(404).end();return;}
 requests.push({path,range:req.headers.range??null,at:performance.now()});
 const data=await readFile(row.path);
 const range=/^bytes=(\d+)-(\d*)$/u.exec(req.headers.range??'');
 if(range){const from=Number(range[1]),to=range[2]?Math.min(Number(range[2]),data.length-1):data.length-1;
  if(from>to){res.writeHead(416,{'Content-Range':'bytes */'+data.length}).end();return;}
  res.writeHead(206,{'Content-Type':row.type,'Content-Length':to-from+1,'Accept-Ranges':'bytes','Content-Range':`bytes ${from}-${to}/${data.length}`}).end(data.subarray(from,to+1));return;
 }
 res.writeHead(200,{'Content-Type':row.type,'Content-Length':data.length,'Accept-Ranges':'bytes','Cache-Control':'no-store'}).end(data);
 }catch(e){res.writeHead(500).end(String(e))}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const root='http://127.0.0.1:'+server.address().port+'/';
async function pss(){
 const tbl=new Map();
 for(const x of await readdir('/proc'))if(/^\d+$/.test(x))try{const stat=await readFile('/proc/'+x+'/stat','utf8');tbl.set(Number(x),Number(stat.slice(stat.lastIndexOf(')')+2).split(' ')[1]));}catch{}
 const ids=new Set([process.pid]);for(let changed=true;changed;){changed=false;for(const [pid,parent] of tbl)if(ids.has(parent)&&!ids.has(pid)){ids.add(pid);changed=true}}
 ids.delete(process.pid);let bytes=0,valid=0;
 for(const pid of ids){try{const f=await readFile('/proc/'+pid+'/smaps_rollup','utf8');const m=/^Pss:\s+(\d+)\s+kB$/m.exec(f);if(m){bytes+=Number(m[1])*1024;valid++;}}catch{}}
 return {bytes,processes:ids.size,measured:valid,valid:valid>0&&valid===ids.size};
}
const browser=await chromium.launch({executablePath:process.env.CHROME_SHELL,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
let context, page, sampler, chain=Promise.resolve(),samples=[],receipts=[],faults=[],sampleError;
let start=performance.now();
try{
 context=await browser.newContext({...devices[profile],locale:'uk-UA'});page=await context.newPage();page.on('pageerror',e=>faults.push(e.message));page.on('crash',()=>faults.push('crash'));
 await page.goto(root);await page.waitForFunction(()=>window.ready);await page.waitForTimeout(1000);
 // Cold baseline from loaded page with no attached media; no screenshot or
 // decoder before sampling. Separate browser per mode and profile.
 const baseline=await pss();if(!baseline.valid)throw Error('invalid baseline');
 start=performance.now();samples.push({ms:0,...baseline});
 const beforeRequests=requests.length;
 await page.locator('#start').click();
 sampler=setInterval(()=>{chain=chain.then(async()=>samples.push({ms:Math.round(performance.now()-start),...await pss()})).catch(e=>{sampleError=e.message});},250);
 try{
  for(const row of [...rows,...rows]){
   const r=await page.evaluate(row=>window.runClip(row),row);receipts.push(r);
   console.log(row.id,r.presentedFPS.toFixed(2),r.callbacks);
   if(!r.started||r.callbacks<2||r.width!==540||r.height!==960||faults.length)throw Error('Incomplete clip '+row.id);
  }
 }finally{clearInterval(sampler);await chain;}
 samples.push({ms:Math.round(performance.now()-start),...await pss()});
 const metrics=await page.evaluate(()=>window.metrics());
 const cleanup=await page.evaluate(()=>window.cleanup());
 const valid=samples.filter(x=>x.valid);const peak=Math.max(...valid.map(x=>x.bytes));const firstEnd=receipts[0].wallMs;
 const firstPeak=Math.max(...valid.filter(x=>x.ms<firstEnd).map(x=>x.bytes));
 const fps=receipts.map(x=>x.presentedFPS).sort((a,b)=>a-b);
 const result={profile,mode,engine:'Chromium '+browser.version(),physicalDevice:false,scope:'same six signed review MP4, isolated native video loader only; muted, no full game',baselineBytes:baseline.bytes,absolutePeakBytes:peak,peakGrowthBytes:peak-baseline.bytes,firstClipPeakBytes:firstPeak,memoryPass:peak-baseline.bytes<=30000000,medianFPS:(fps[5]+fps[6])/2,fpsPass:(fps[5]+fps[6])/2>=30,receipts,metrics,cleanup,requestsBeforeStart:beforeRequests,requests,faults,sampleError:samples.some(x=>!x.valid)?'incomplete PSS sample(s)':sampleError,samples};
 await writeFile(join(output,'receipt.json'),JSON.stringify(result,null,2)+'\n');
 // Screenshots strictly outside timed interval.
 await page.evaluate(row=>{void window.runClip(row)},initial?rows.find(x=>x.id==='listen-review'):rows[0]);await page.waitForTimeout(1300);
 await page.screenshot({path:join(output,'listen.png')});
 await page.evaluate(()=>window.cleanup());
 console.log(JSON.stringify({profile,mode,peak:result.absolutePeakBytes,growth:result.peakGrowthBytes,fps:result.medianFPS,metrics,cleanup}));
}finally{clearInterval(sampler);await context?.close();await browser.close();await new Promise(r=>server.close(r));}
