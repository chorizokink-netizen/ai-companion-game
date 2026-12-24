// Isolated candidate intake; never imports or changes ACTIVE_HEROINE.
// This measures actual decoded master-media playback, not the production
// game or physical iPhone. The selected heroine still needs full game CI.
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {lstat,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {webkit,devices} from '@playwright/test';
import {inspectManifest} from './validate-heroine.mjs';

const sha=data=>createHash('sha256').update(data).digest('hex');
const requireThat=(value,reason)=>{if(!value)throw Error(reason);};
const metric='Linux browser descendant tree PSS (KiB × 1024)';
const durationMs=600_000;

// Snapshot the child tree of this dedicated runner, excluding the runner
// itself. Playwright's browser process and all WebKit renderers are children.
async function processMemory(){
 const table=new Map();
 for(const name of await readdir('/proc'))if(/^\d+$/.test(name)){
  const pid=Number(name);
  try{const row=await readFile(`/proc/${pid}/stat`,'utf8');const tail=row.slice(row.lastIndexOf(')')+2).split(' ');table.set(pid,Number(tail[1]));}catch{}
 }
 const ids=new Set([process.pid]);
 for(let changed=true;changed;){changed=false;for(const [pid,parent] of table)if(ids.has(parent)&&!ids.has(pid)){ids.add(pid);changed=true;}}
 ids.delete(process.pid);
 requireThat(ids.size>0,'No browser child processes found');
 let bytes=0,measured=0;
 for(const pid of ids){
  try{const row=await readFile(`/proc/${pid}/smaps_rollup`,'utf8');const match=/^Pss:\s+(\d+)\s+kB$/mu.exec(row);requireThat(match,`Missing PSS for ${pid}`);bytes+=Number(match[1])*1024;measured++;}
  catch(error){if(['ENOENT','ESRCH'].includes(error.code))continue;throw error;}
 }
 requireThat(measured>0&&measured===ids.size,'Incomplete descendant PSS measurement; repeat in dedicated Linux runner');
 return {bytes,processes:ids.size,measured};
}
const html='<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#111;width:100%;height:100%}video{width:100%;height:100%;object-fit:cover}p{position:fixed;bottom:2rem;color:white;background:#1118}</style><video playsinline></video><p></p><button id="prime" style="position:fixed;top:0">Start intake</button>';
async function main(){
 const [manifestArg,outArg]=process.argv.slice(2);
 requireThat(manifestArg&&outArg,'usage: node scripts/review-heroine-memory.mjs <master/manifest.json> <memory.json>');
 requireThat(process.platform==='linux','Run on a dedicated Linux WebKit emulator (PSS required)');
 const source=dirname(resolve(manifestArg)),raw=await readFile(resolve(manifestArg));
 const manifest=JSON.parse(raw),inventory=inspectManifest(manifest); // strict signed inventory/candidate shape
 const rows=inventory.rows;
 const files=new Map();
 for(const {clip} of rows){const path=join(source,clip.file);requireThat((await lstat(path)).isFile(),'Invalid media '+clip.file);const data=await readFile(path);requireThat(data.length===clip.bytes&&sha(data)===clip.sha256,'Media mismatch '+clip.file);files.set(clip.file,{path,size:data.length});}
 // Serve exact source media with Range support; never read unknown paths or
 // publish outside this loopback review server.
 const server=createServer(async(req,res)=>{
  try{
   const path=new URL(req.url,'http://127.0.0.1').pathname;
   if(path==='/'){res.writeHead(200,{'content-type':'text/html'}).end(html);return;}
   const file=files.get(path.slice(1));if(!file){res.writeHead(404).end();return;}
   const body=await readFile(file.path);const range=/^bytes=(\d+)-(\d*)$/u.exec(req.headers.range??'');
   if(range){const from=Number(range[1]),to=range[2]?Math.min(Number(range[2]),body.length-1):body.length-1;if(from>to){res.writeHead(416,{'content-range':`bytes */${body.length}`}).end();return;}res.writeHead(206,{'content-type':'video/mp4','accept-ranges':'bytes','content-range':`bytes ${from}-${to}/${body.length}`,'content-length':to-from+1}).end(body.subarray(from,to+1));}
   else res.writeHead(200,{'content-type':'video/mp4','accept-ranges':'bytes','content-length':body.length}).end(body);
  }catch{res.writeHead(500).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${server.address().port}/`;
 const results=[];
 try{
  for(const profile of ['iPhone 13','iPhone SE']){
   const browser=await webkit.launch({headless:true});let page,context;
   try{
    const faults=[];context=await browser.newContext({...devices[profile],locale:'uk-UA'});page=await context.newPage();page.on('pageerror',e=>faults.push(e.message));page.on('crash',()=>faults.push('renderer crashed'));
    await page.goto(url);await page.locator('#prime').click();
    const first=await processMemory();const start=performance.now();const samples=[{elapsedMs:0,...first}],observedVideoSha256={};let successfulTurns=0,renderedFrames=0;
    const play=async row=>{
      await page.evaluate(({file,subtitle,voiced,duration})=>{
        const v=document.querySelector('video');v.pause();v.removeAttribute('src');v.load();v.muted=!voiced;v.src='/'+file;document.querySelector('p').textContent=subtitle??'';
        let count=0,frameId,watchdog,initialQuality=0;
        const quality=()=>v.getVideoPlaybackQuality?.().totalVideoFrames??v.webkitDecodedFrameCount??0;
        window.heroineClipReceipt=new Promise((res,rej)=>{
          const clean=()=>{clearTimeout(watchdog);if(frameId!==undefined)v.cancelVideoFrameCallback?.(frameId);v.onended=v.onerror=null;};
          const failure=error=>{clean();rej(error);};
          const frame=()=>{count++;frameId=v.requestVideoFrameCallback(frame);};
          v.onended=()=>{const frames=Math.max(count,Math.max(0,quality()-initialQuality));clean();res({frames,time:v.currentTime,ended:true,width:v.videoWidth,height:v.videoHeight});};
          v.onerror=()=>failure(Error('media decode error'));
          document.querySelector('#prime').onclick=()=>{
            initialQuality=quality();
            if(typeof v.requestVideoFrameCallback==='function')frameId=v.requestVideoFrameCallback(frame);
            watchdog=setTimeout(()=>failure(Error('media stalled')),Math.max(8000,duration+4000));
            v.play().catch(failure);
          };
        });
        window.heroineClipReceipt.catch(()=>{});
      },{file:row.clip.file,subtitle:row.clip.subtitle,voiced:row.voiced,duration:row.clip.durationMs});
      await page.locator('#prime').click();
      const receipt=await page.evaluate(()=>window.heroineClipReceipt);
      requireThat(receipt.ended&&receipt.frames>=2&&receipt.time>0&&receipt.width===1080&&receipt.height===1920,'Candidate did not decode full clip '+row.key);
      renderedFrames+=receipt.frames;observedVideoSha256[row.key]=row.clip.sha256;
      if(row.voiced)successfulTurns++;
    };
    const required=rows.filter(r=>!r.voiced||['phrase:hello','phrase:intro-day','phrase:intro-night'].includes(r.key));
    const phrases=rows.filter(r=>r.voiced).sort((a,b)=>a.clip.durationMs-b.clip.durationMs);
    requireThat(phrases.length>0,'No voiced candidate turns');
    let next=0,sampling=Promise.resolve(),sampleError;
    const sampler=setInterval(()=>{sampling=sampling.then(async()=>{if(!sampleError)samples.push({elapsedMs:Math.round(performance.now()-start),...await processMemory()});}).catch(error=>{sampleError=error;});},10_000);
    // Sample exactly while the call is active; a 600s test cannot be faked
    // by a short run or pre/post only. Finish the last clip in full.
    try{while(performance.now()-start<durationMs){
      const row=next<required.length?required[next]:phrases[(next-required.length)%phrases.length];
      await play(row);next++;
      if(sampleError)throw sampleError;
      if(faults.length)throw Error(faults.join('; '));
    }}finally{clearInterval(sampler);await sampling;}
    if(sampleError)throw sampleError;
    const elapsed=Math.ceil(performance.now()-start);const final=await processMemory();if(samples.at(-1).elapsedMs===elapsed)samples.pop();samples.push({elapsedMs:elapsed,...final});
    const result={profile,scope:'candidate-master-media',engine:'webkit',browserVersion:browser.version(),physicalDevice:false,portraitId:manifest.portraitId,manifestSha256:sha(raw),metric,durationMs:elapsed,successfulTurns,crashes:0,stuck:0,jsErrors:faults,renderedFrames,observedVideoSha256,samples};
    requireThat(successfulTurns>=45&&faults.length===0,'Insufficient successful decoded turns');
    results.push(result);
   }finally{await context?.close();await browser.close();}
  }
  await writeFile(resolve(outArg),JSON.stringify(results,null,2)+'\n');
  console.log('Measured two 600s emulator profiles; attach memory array to qa.json and run validator (does not certify lip-sync).');
 }finally{server.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
