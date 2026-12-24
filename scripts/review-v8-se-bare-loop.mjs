import {webkit,devices} from '@playwright/test';
import {createServer} from 'node:http';
import {createReadStream,readFileSync,readdirSync} from 'node:fs';
import {mkdir,stat,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const [site,dest]=process.argv.slice(2);
assert(site&&dest);
const root=resolve(site,'media-v8-270/neural-packs/v8/mira-2'),out=resolve(dest);
await mkdir(out,{recursive:true});
const clips=['say-intro-night.mp4','state-night-listen.mp4'];
for(const name of clips)assert((await stat(join(root,name))).size>0);
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#111}video{width:100vw;height:100dvh;object-fit:cover}button{position:absolute;z-index:2;top:15px;left:15px}</style><button id="start">Start</button><video playsinline preload="metadata"></video><script>
const v=document.querySelector('video');let generation=0,frames=0,listenFrames=0,startedAt=performance.now(),listenAt=null,current='',fault=null,events=[];
const log=(event)=>{if(events.length<40)events.push({event,t:(performance.now()-startedAt)/1000,current,time:v.currentTime,ready:v.readyState});};
v.addEventListener('playing',()=>{log('playing');const g=++generation;const tick=(_,m)=>{if(g!==generation||!v.getAttribute('src')||v.paused)return;frames++;if(current==='listen')listenFrames++;v.requestVideoFrameCallback(tick);};v.requestVideoFrameCallback(tick);});
v.addEventListener('emptied',()=>{generation++;log('emptied');});
v.addEventListener('error',()=>{fault='video error '+v.error?.code;log('error');});
function play(what){current=what;v.loop=what==='listen';v.muted=what==='listen';v.src='/'+(what==='listen'?'state-night-listen.mp4':'say-intro-night.mp4');if(what==='listen')listenAt=performance.now();return v.play();}
v.addEventListener('ended',async()=>{if(current!=='greeting')return;log('greeting-ended');let timeout;const empty=new Promise(r=>{const done=()=>{clearTimeout(timeout);v.removeEventListener('emptied',done);r();};v.addEventListener('emptied',done,{once:true});timeout=setTimeout(done,150);});v.pause();v.removeAttribute('src');v.load();await empty;if(v.getAttribute('src')||v.readyState!==0){fault='greeting not empty';return;}try{await play('listen');}catch(e){fault=String(e);}});
document.querySelector('#start').onclick=()=>{document.querySelector('#start').remove();play(location.search.includes('handoff')?'greeting':'listen').catch(e=>{fault=String(e);});};
window.state=()=>({current,frames,listenFrames,listenElapsed:listenAt===null?null:(performance.now()-listenAt)/1000,time:v.currentTime,width:v.videoWidth,height:v.videoHeight,paused:v.paused,seeking:v.seeking,ready:v.readyState,fault,events});
</script>`;
let active=new Map(),peakPaths=0;
const server=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 if(pathname==='/'){res.writeHead(200,{'content-type':'text/html'}).end(html);return;}
 const name=pathname.slice(1);if(!clips.includes(name)){res.writeHead(404).end();return;}
 const path=join(root,name),{size}=await stat(path);
 let start=0,end=size-1;
 const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
 if(range){start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]));if(start>end){res.writeHead(416,{'content-range':`bytes */${size}`}).end();return;}}
 const headers={'content-type':'video/mp4','content-length':end-start+1,'accept-ranges':'bytes','cache-control':'no-store'};
 if(range)headers['content-range']=`bytes ${start}-${end}/${size}`;
 res.writeHead(range?206:200,headers);if(req.method==='HEAD'){res.end();return;}
 active.set(name,(active.get(name)||0)+1);peakPaths=Math.max(peakPaths,active.size);
 const stream=createReadStream(path,{start,end});res.on('close',()=>{stream.destroy();let n=(active.get(name)||1)-1;if(n)active.set(name,n);else active.delete(name);});stream.on('error',()=>res.destroy());stream.pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
function pss(){
 let total=0,web=0;
 for(const pid of readdirSync('/proc').filter(x=>/^\d+$/.test(x))){try{
  const name=/^Name:\s*(\S+)/m.exec(readFileSync('/proc/'+pid+'/status','utf8'))?.[1];
  if(!/^(?:MiniBrowser|WPEWebProcess|WPENetworkProce|WPEWPEService|WebKitWebProces|WebKitNetworkPr)$/.test(name))continue;
  const bytes=Number(/^Pss:\s*(\d+) kB/m.exec(readFileSync('/proc/'+pid+'/smaps_rollup','utf8'))?.[1])*1024;
  if(Number.isFinite(bytes)){total+=bytes;if(/WebProces/.test(name))web+=bytes;}
 }catch{}}
 return {pssBytes:total,webBytes:web};
}
const results=[];
for(const mode of ['bare-listen','handoff']){
 let browser,page,crash=false,error=null,baseline=null,rows=[];
 peakPaths=0;active.clear();
 try{
  browser=await webkit.launch();
  const context=await browser.newContext({...devices['iPhone SE'],locale:'uk-UA'});
  page=await context.newPage();page.on('crash',()=>{crash=true;});
  await page.goto(`http://127.0.0.1:${server.address().port}/?${mode}`);
  baseline=pss();assert(baseline.webBytes>0,'Missing web process PSS');
  const epoch=performance.now();await page.locator('#start').click();
  while(performance.now()-epoch<50000){
   if(crash)throw Error('page crashed');
   const state=await page.evaluate(()=>window.state());
   rows.push({t:(performance.now()-epoch)/1000,...pss(),...state});
   if(state.fault)throw Error(state.fault);
   if(state.listenElapsed>=42)break;
   await page.waitForTimeout(500);
  }
 }catch(e){error=String(e);}
 finally{await browser?.close().catch(()=>{});}
 const last=rows.at(-1),listen=rows.filter(x=>x.current==='listen'&&x.listenFrames>0),first=listen[0];
 let maxStall=0,lastAdvance=first?.t,prior=first?.listenFrames;
 for(const row of listen){if(row.listenFrames!==prior){prior=row.listenFrames;lastAdvance=row.t;}maxStall=Math.max(maxStall,row.t-lastAdvance);}
 const summary={mode,physicalDevice:false,diagnosticOnly:true,seconds:last?.listenElapsed??null,listenFrames:last?.listenFrames??0,firstListenFrameSeconds:first?.listenElapsed??null,finalWidth:last?.width??0,finalHeight:last?.height??0,actualFps:first&&last&&last.t>first.t?(last.listenFrames-first.listenFrames)/(last.t-first.t):null,maxStallSeconds:maxStall,peakPaths,crash,error,fullPeakDeltaBytes:baseline&&rows.length?Math.max(...rows.map(x=>x.pssBytes))-baseline.pssBytes:null,activePeakDeltaBytes:first?Math.max(...listen.map(x=>x.pssBytes))-first.pssBytes:null,events:last?.events??[]};
 results.push(summary);await writeFile(join(out,mode+'.json'),JSON.stringify({summary,rows},null,2));console.log(JSON.stringify(summary));
}
await writeFile(join(out,'summary.json'),JSON.stringify(results,null,2));
server.close();
if(results.some(r=>r.error||r.crash||r.maxStallSeconds>2||r.seconds<40||!r.listenFrames||r.actualFps<24||r.finalWidth!==270||r.finalHeight!==480||r.peakPaths>1))process.exitCode=1;
