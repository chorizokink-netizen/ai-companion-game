import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';

function summarize(raw) {
 const heap=JSON.parse(raw);
 if(!Array.isArray(heap.nodes)||!Array.isArray(heap.nodeClassNames)||heap.nodes.length%4)
  throw Error('Unsupported JavaScriptCore heap snapshot shape');
 const byClass=Object.create(null);
 for(let i=0;i<heap.nodes.length;i+=4){
  const [,bytes,ci]=heap.nodes.slice(i,i+3);
  const name=heap.nodeClassNames[ci];
  if(typeof name!=='string')throw Error('Invalid heap snapshot class');
  const row=byClass[name]??={count:0,bytes:0};row.count++;row.bytes+=bytes;
 }
 return byClass;
}

export function startMemoryProfiler(page,call,out,arm,pss) {
 // Playwright is pinned by package-lock. The public CDP API is Chromium only.
 const serverPage=page._connection?.toImpl?.(page);
 const session=serverPage?.delegate?._session;
 if(typeof session?.send!=='function')throw Error('Pinned WebKit inspector session unavailable');
 let tracking=null, latest=null;
 session.on('Memory.trackingUpdate',p=>{latest=p.event;});
 const init=(async()=>{
  try{await session.send('Memory.enable');await session.send('Memory.startTracking');tracking='active';}
  catch(e){tracking=String(e);}
 })();
 return async mark=>{
  await init;
  const before=pss();
  const resources=await call.evaluate(async el=>{
   const media=[...el.querySelectorAll('video')].map(v=>({width:v.videoWidth,height:v.videoHeight,source:Boolean(v.src||v.srcObject),
    decoded:v.getVideoPlaybackQuality?.().totalVideoFrames??v.webkitDecodedFrameCount??null}));
   const cache=[];
   for(const name of await caches.keys()){
    const paths=(await (await caches.open(name)).keys()).map(r=>new URL(r.url).pathname).filter(p=>p.endsWith('.mp4'));
    if(paths.length)cache.push({name,clips:paths.length});
   }
   return {domNodes:document.getElementsByTagName('*').length,media,liveVideoBlobs:window.memoryV8Probe.stats().live,canvases:[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height]),cache};
  });
  const result=await session.send('Heap.snapshot');
  if(typeof result?.snapshotData!=='string')throw Error('Missing JavaScriptCore heap snapshot');
  const key=arm+'-heap-'+mark;
  await writeFile(join(out,key+'.json.gz'),gzipSync(result.snapshotData));
  await writeFile(join(out,key+'-summary.json'),JSON.stringify({mark,resources,pssBeforeSnapshot:before,tracking,webkitNativeCategories:latest??null,byClass:summarize(result.snapshotData)},null,2));
 };
}

export async function captureNativeFrame(page,call,out,arm){
 try{
 const encoded=await call.evaluate(async el=>{
  const v=el.querySelector('video.film[data-front="true"][data-ready="true"]');
  if(!v||v.videoWidth!==1080||v.videoHeight!==1920)throw Error('Missing 1080×1920 native frame');
  v.pause();
   if(Math.abs(v.currentTime-0.61)>0.0001)await new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);v.removeEventListener('seeked',done);};
    const done=()=>{cleanup();resolve();};
    const timer=setTimeout(()=>{cleanup();reject(Error('Frame seek timed out'));},5000);
    v.addEventListener('seeked',done);
    v.currentTime=0.61;
   });
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;
   canvas.getContext('2d').drawImage(v,0,0);
   const png=canvas.toDataURL('image/png');canvas.width=canvas.height=0;
   return png.split(',')[1];
 });
 await writeFile(join(out,arm+'-frame-1080x1920.png'),Buffer.from(encoded,'base64'));
 await page.screenshot({path:join(out,arm+'-call-viewport.png'),scale:'device'});
 }finally{
  await call.evaluate(async el=>{
   const v=el.querySelector('video.film[data-front="true"][data-ready="true"]');
   if(v)await v.play();
  });
 }
}
