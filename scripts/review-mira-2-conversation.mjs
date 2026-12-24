import {chromium,devices,expect} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,extname,join} from 'node:path';
import {createServer} from 'node:http';
import sharp from 'sharp';
import {isDisabledCompanionAsset} from '../shared/companions.mjs';
// The standard 3D review server does not serve nested directory indexes;
// serve the real production artifact and its audio/video MIME types instead.
const prefix='/ai-companion-game/';
const dist=resolve(process.env.MIRA_CONVERSATION_DIST||'dist');
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.glb':'model/gltf-binary','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const server=process.env.MIRA_CONVERSATION_URL?null:createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 if(!pathname.startsWith(prefix)){res.writeHead(404).end();return;}
 const name=pathname.slice(prefix.length)+(pathname.endsWith('/')?'index.html':'');
 try{const data=await readFile(join(dist,name));res.writeHead(200,{'content-type':types[extname(name)]??'application/octet-stream'}).end(data);}
 catch{res.writeHead(404).end();}
});
if(server)await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=process.env.MIRA_CONVERSATION_URL||('http://127.0.0.1:'+server.address().port+prefix);
const out=resolve(process.env.MIRA_CONVERSATION_REVIEW||'status/review/mira-2-conversation');
const remote=url.startsWith('https://'),engine=process.env.MIRA_CALL_CHROMIUM;
const browser=await chromium.launch({executablePath:engine,proxy:remote?{server:process.env.HTTPS_PROXY}:undefined,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']});
await mkdir(out,{recursive:true});
const rows=[];
const input=['Я втомилася.','Я дуже рада.','Сьогодні поганий день.','Як справи?','На добраніч.'];
const devicesToRun=process.env.MIRA_CONVERSATION_DEVICE?[process.env.MIRA_CONVERSATION_DEVICE]:['iPhone 13','iPhone SE'];
const legacy=process.env.MIRA_CONVERSATION_LEGACY==='1';
try {
 for(const device of devicesToRun){
  const ctx=await browser.newContext({...devices[device],ignoreHTTPSErrors:remote,locale:'uk-UA',permissions:['microphone']});
  const requests=[],faults=[];ctx.on('request',r=>requests.push(r.url()));
  await ctx.addInitScript(({legacy})=>{
   Date.prototype.getHours=()=>12;
   if(!location.pathname.includes('/video-mode/'))return;
   if(legacy)delete AbortSignal.any;
   window.qa={pcm:[],turns:[],index:0,states:[],starts:0};
   // Keep a bounded, real displayed-frame trace so short replies are
   // measured before the listening loop replaces their video.
   setInterval(()=>{
    const call=document.querySelector('#call'),film=call?.querySelector('.film[data-front=true][data-ready=true]');
    if(call?.dataset.audio==='playing'&&film){
     qa.states.push({at:performance.now(),clip:call.dataset.clip,time:film.currentTime});
     if(qa.states.length>3000)qa.states.shift();
    }
   },35);
   class Mic{
    start(){window.testRecognizer=this;qa.starts++;queueMicrotask(()=>this.onstart?.());}
    abort(){}
   }
   Object.defineProperty(window,'SpeechRecognition',{value:Mic});
   Object.defineProperty(window,'webkitSpeechRecognition',{value:Mic});
   const proto=AudioBufferSourceNode.prototype,start=proto.start,stop=proto.stop;
   const sourceRows=new WeakMap();
   proto.start=function(...args){
    const value=start.apply(this,args);
    if(this.buffer){
     const pcm=this.buffer.getChannelData(0);let nonzero=0,max=0,onset=null;
     // Count actual nonzero PCM and locate first 5ms block above the same
     // RMS .015 threshold as the call-ack benchmark.
     const block=Math.round(this.buffer.sampleRate*.005);
     for(let i=0;i<pcm.length;i++){const x=pcm[i];if(Math.abs(x)>1e-5)nonzero++;max=Math.max(max,Math.abs(x));}
     for(let i=0;i+block<=pcm.length;i+=block){
      let e=0;for(let j=i;j<i+block;j++)e+=pcm[j]**2;
      if(Math.sqrt(e/block)>.015){onset=1000*i/this.buffer.sampleRate/this.playbackRate.value;break;}
     }
     const duration=(args[2]??(this.buffer.duration-(args[1]??0)))/this.playbackRate.value;
     const row={at:performance.now(),contextAt:this.context.currentTime,nonzero,max,sampleRate:this.buffer.sampleRate,pcmOnsetOffsetMs:onset,duration,context:this.context.state,stopAt:null};
     qa.pcm.push(row);sourceRows.set(this,row);
    }
    return value;
   };
   proto.stop=function(...args){
    const row=sourceRows.get(this);
    if(row&&row.stopAt===null){row.stopAt=performance.now();row.audioElapsed=this.context.currentTime-row.contextAt;}
    return stop.apply(this,args);
   };
  },{legacy});
  const pg=await ctx.newPage();pg.on('pageerror',e=>faults.push(e.message));
  await pg.goto(url,{waitUntil:'domcontentloaded'});await pg.locator('#entry-yes').tap();
  await expect(pg.locator('[data-persona]')).toHaveCount(1);await pg.locator('[data-persona=female]').tap();
  const iframe=pg.locator('iframe[data-call-video-frame]'),f=pg.frameLocator('iframe[data-call-video-frame]'),c=f.locator('#call');
  await expect(iframe).toHaveAttribute('src',/face=mira-2(?:&|$)/u);
  await expect(c).toHaveAttribute('data-portrait','mira-2',{timeout:15000});
  await f.getByRole('button',{name:'Відповісти'}).tap();
  await expect(c).toHaveAttribute('data-audio','playing',{timeout:30000});await expect(c).toHaveAttribute('data-audio','idle',{timeout:30000});
  await expect(c).toHaveAttribute('data-mic','listening');
  const capture=await f.locator('body').evaluate(async()=>{
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});const track=stream.getAudioTracks()[0];const state=track.readyState;
   track.stop();return {tracks:1,readyState:state,synthetic:true};
  });
  expect(capture.readyState).toBe('live');
  const result={device,legacy,microphone:capture,recognitionFixture:true,turns:[],disabledRequests:0,errors:faults};
  for(let i=0;i<input.length;i++){
   await pg.waitForTimeout(650);
   const before=await f.locator('body').evaluate(()=>qa.pcm.length);
   await f.locator('body').evaluate((_,text)=>{
    window.qa.inputAt=performance.now();
    const result=Object.assign([{transcript:text}],{isFinal:true});
    const results=Array.from({length:qa.index+1},(_,i)=>i===qa.index?result:{isFinal:false});
    window.testRecognizer.onresult({resultIndex:qa.index++,results});
   },input[i]);
   await expect(c).toHaveAttribute('data-audio','playing',{timeout:25000});await expect(c).toHaveAttribute('data-reply','cached');
   await expect(f.locator('#caption')).toBeVisible();
   const caption=await f.locator('#caption').textContent(),clip=await c.getAttribute('data-clip');
   expect(caption.trim().length).toBeGreaterThan(1);
   const start=await f.locator('body').evaluate((_,{before})=>{
    const row=qa.pcm.slice(before).find(x=>x.nonzero>1000);
    return row?{...row,latencyMs:Math.round(row.at-qa.inputAt)}:null;
   },{before});
   if(!start)throw Error('Missing PCM start for '+input[i]);
   let changed=null;
   // For the screenshot proof sample the first long reply while it is
   // still visible; do not compare a short farewell with the listening loop.
   if(i===0){
    const a=await pg.screenshot({scale:'css'});await pg.waitForTimeout(350);
    const b=await pg.screenshot({scale:'css'});await expect(c).toHaveAttribute('data-clip',clip);
    const crop=buf=>sharp(buf).resize(160,280,{fit:'fill'}).extract({left:66,top:84,width:28,height:20}).removeAlpha().raw().toBuffer();
    const [ap,bp]=await Promise.all([crop(a),crop(b)]);changed=0;
    for(let p=0;p<ap.length;p+=3)if([0,1,2].some(k=>Math.abs(ap[p+k]-bp[p+k])>4))changed++;
    expect(changed).toBeGreaterThan(15);
    await sharp(b).webp({quality:90}).toFile(resolve(out,device.replaceAll(' ','-')+'-reply.webp'));
   }
   await expect(c).toHaveAttribute('data-audio','idle',{timeout:20000});await expect(c).toHaveAttribute('data-clip','listen',{timeout:7000});
   const done=await f.locator('body').evaluate((_,{before})=>qa.pcm.slice(before).find(x=>x.nonzero>1000),{before});
   const times=await f.locator('body').evaluate((_,clip)=>qa.states.filter(x=>x.at>=qa.inputAt&&x.clip===clip).map(x=>x.time),clip);
   expect(times.length).toBeGreaterThan(2);const t1=times[0],t2=Math.max(...times);
   expect(t2).toBeGreaterThan(t1);
   const truncatedMs=Math.round(1000*(done.duration-done.audioElapsed));
   expect(Number.isFinite(truncatedMs)).toBe(true);
   expect(truncatedMs).toBeLessThanOrEqual(10); // Permit a few audio clock quanta of measurement noise.
   expect(done.pcmOnsetOffsetMs).not.toBeNull();
   result.turns.push({input:input[i],caption,clip,latencyMs:start.latencyMs,estimatedAudiblePcmMs:Math.round(start.latencyMs+done.pcmOnsetOffsetMs),pcm:done.nonzero,mouthCropChangedPixels:changed,videoTime:[t1,t2],expectedAudioMs:Math.round(done.duration*1000),playedAudioMs:Math.round(done.audioElapsed*1000),truncatedMs,returnedToListen:true});
   console.log(JSON.stringify(result.turns.at(-1)));
  }
  result.disabledRequests=requests.filter(u=>isDisabledCompanionAsset(new URL(u).pathname)).length;
  expect(result.disabledRequests).toBe(0);expect(faults).toEqual([]);rows.push(result);await ctx.close();
 }
}finally {
 await writeFile(resolve(out,'checks.json'),JSON.stringify({url,browser:browser.version(),physicalDevice:false,rows},null,2)+'\n');
 await browser.close();server?.close();
}
