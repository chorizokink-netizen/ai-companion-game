/* Standalone decode and simultaneous AAC/MP4 playback of the reviewed 540p bytes.
   Use actual application integration separately; this is not physical iOS. */
const {chromium,webkit,devices}=require('playwright');
const {readFile,readdir,writeFile}=require('node:fs/promises');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {join,resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');

const [engine,rootPath,checksPath,output,live]=process.argv.slice(2);
assert.ok(['webkit','chromium'].includes(engine));
const sha=a=>createHash('sha256').update(a).digest('hex');
const root=resolve(rootPath);
const release=(awaitable=>awaitable)(async()=> (await readdir(join(root,'video-mode'))).filter(d=>d.startsWith('media-mobile-540-')));
const mime={'.html':'text/html','.mp4':'video/mp4','.m4a':'audio/mp4','.json':'application/json'};
const player=`<!doctype html><meta charset="utf-8"><title>Порівняння медіа</title><button id="ready">Показати</button><video playsinline muted></video>
<script>
const v=document.querySelector('video');let c;
document.querySelector('button').onclick=()=>{c=new AudioContext();c.resume();window.armed=true;};
function timeout(ms,phase){return new Promise((_res,rej)=>setTimeout(()=>rej(Error('media timeout: '+phase+' ready='+v.readyState+' time='+v.currentTime+' ended='+v.ended)),ms));}
async function clip(url,audio,frame_count){
 const response=await fetch(audio); if(!response.ok)throw Error('AAC '+response.status);
 const buffer=await c.decodeAudioData(await response.arrayBuffer()); const track=c.createBufferSource();
 track.buffer=buffer; const gain=c.createGain();gain.gain.value=.05;track.connect(gain);gain.connect(c.destination);
 const seen=[]; let first=null, stop=false, callback;
 const frame=(_now,info)=>{if(info.mediaTime>0)seen.push(info.mediaTime);if(!stop&&!v.ended&&seen.length<60)callback=v.requestVideoFrameCallback(frame);};
 const fallback=()=>{if(v.currentTime>0)seen.push(v.currentTime);};
 v.addEventListener('timeupdate',fallback);
 const event=(el,id)=>new Promise((res,rej)=>{el.addEventListener(id,res,{once:true});el.addEventListener('error',()=>rej(Error('cannot play media')),{once:true});});
 const read=event(v,'loadedmetadata');v.src=url;
 await Promise.race([read,timeout(18000,'metadata')]);
 const started=event(v,'playing'); if(v.requestVideoFrameCallback)callback=v.requestVideoFrameCallback(frame);
 await Promise.race([Promise.all([v.play(),started]),timeout(18000,'play')]);
 first={time:v.currentTime,at:performance.now()};track.start();
 await Promise.race([new Promise(res=>{const s=setInterval(()=>{if((seen.length>=3||v.getVideoPlaybackQuality?.().totalVideoFrames>=3)&&v.currentTime>.13){clearInterval(s);res()}},20)}),timeout(18000,'frame')]);
 const canvas=document.createElement('canvas');canvas.width=12;canvas.height=16;
 const ctx=canvas.getContext('2d');ctx.drawImage(v,0,0,12,16);const a=ctx.getImageData(0,0,12,16).data;
 let lum=0; for(let n=0;n<a.length;n+=4)lum+=.2126*a[n]+.7152*a[n+1]+.0722*a[n+2];
 const result={width:v.videoWidth,height:v.videoHeight,frames:Math.max(seen.length,v.getVideoPlaybackQuality?.().totalVideoFrames??0),currentTime:v.currentTime,
  firstVideoSeconds:first.time,duration:v.duration,pcmFrames:buffer.length,audioSampleRate:buffer.sampleRate,audioContext:c.state,luma:lum/192};
 stop=true; if(callback&&v.cancelVideoFrameCallback)v.cancelVideoFrameCallback(callback); v.removeEventListener('timeupdate',fallback); track.stop();track.disconnect();v.pause();v.removeAttribute('src');v.load();
 return result;
}
</script>`;
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/')return res.writeHead(200,{'content-type':'text/html'}).end(player);
  const target=resolve(root,'.'+path);
  if(!target.startsWith(root+sep))return res.writeHead(404).end();
  const b=await readFile(target),type=mime[extname(target)]??'application/octet-stream';
  const headers={'content-type':type,'accept-ranges':'bytes','access-control-allow-origin':'*'};
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if(range){
   const start=Number(range[1]),end=range[2]?Math.min(b.length-1,Number(range[2])):b.length-1;
   if(start<=end)return res.writeHead(206,{...headers,'content-range':`bytes ${start}-${end}/${b.length}`,'content-length':end-start+1}).end(b.subarray(start,end+1));
  }
  return res.writeHead(200,{...headers,'content-length':b.length}).end(b);
 }catch{res.writeHead(404).end()}
});
(async()=>{
 const [family]=await release();assert.ok(family);
 const cases=JSON.parse(await readFile(checksPath,'utf8'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const home='http://127.0.0.1:'+server.address().port+'/';
 const base=live??home;
 const executablePath=process.env.MEDIA_BROWSER_PATH;
 const browser=await ({webkit,chromium}[engine]).launch({executablePath,args:engine==='chromium'?['--no-sandbox','--disable-dev-shm-usage']:[]});
 const receipts=[];
 try{
  for(const name of ['iPhone 13','iPhone SE']){
   const {defaultBrowserType,...desc}=devices[name];
   const p=await browser.newPage({...desc});
   try{
    await p.goto(home);
    await p.click('#ready');
    await p.waitForFunction(()=>window.armed);
    for(const [key,row] of Object.entries(cases)){
     const [portrait,id]=key.split('/');
     const relative=`video-mode/${family}/neural-packs/v4/${portrait}/say-${id}`;
     const vp=relative+'.mp4',ap=relative+'.m4a';
     assert.equal(sha(await readFile(join(root,vp))),row.mobileSha256);
     assert.equal(sha(await readFile(join(root,ap))),row.unchangedAacSha256);
     const result=await p.evaluate(({v,a,n})=>clip(v,a,n),{v:base+vp,a:base+ap,n:row.score.frameCount});
     assert.equal(result.width,540);assert.equal(result.height,960);assert.ok(result.pcmFrames>4000);
     assert.ok(result.luma>16&&result.luma<246);assert.ok(result.frames>=3&&result.audioContext==='running');
     assert.ok(Math.abs(result.duration-row.score.frameCount/25)<=.045);
     receipts.push({browser:engine,device:name,physical:false,exactSha256:row.mobileSha256,key,...result});
     await writeFile(output,JSON.stringify(receipts,null,2)+'\n');
     console.log(JSON.stringify(receipts.at(-1)));
    }
   }finally{await p.close()}
  }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
