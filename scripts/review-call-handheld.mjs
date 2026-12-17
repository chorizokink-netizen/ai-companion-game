import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const live='https://chorizokink-netizen.github.io/ai-companion-game/';
const mode=process.env.REVIEW_MODE||'capture';
assert(['capture','fps','smoke','speech'].includes(mode),'REVIEW_MODE: capture, fps, smoke or speech');
const candidate=process.env.REVIEW_URL||(mode==='smoke'?live:'http://127.0.0.1:4276/');
const baseline=process.env.REVIEW_BASELINE_URL;
const revision=process.env.REVIEW_REV||'v1';
const expectedRoom=process.env.REVIEW_EXPECT_ROOM;
const proxy=process.env.REVIEW_PROXY;
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/handheld');
const scope=process.env.REVIEW_SCENARIOS?.split(',');
const media=process.env.REVIEW_MEDIA||'both';
assert(['both','frames','video'].includes(media),'REVIEW_MEDIA: both, frames or video');
const scenarios={
 grip:[.20,2.9,3.65,5.3,8.2],distance:[.2,2.65,5.75,7.25,9.8],table:[.2,2.3,4.5,7.35,9.55],
 walk:[.2,2.55,4.45,6.6,8.4,10.7],show:[.2,3.35,5.4,6.8,8.8,10.8],
};
if(scope)for(const id of scope)assert(id in scenarios,'Unknown scenario '+id);
const casts=[['mira','Міра','female',12],['marko','Марко','male',20]]
 .filter(([id])=>!process.env.REVIEW_CAST||id===process.env.REVIEW_CAST);
assert(casts.length>0,'Unknown REVIEW_CAST');
const viewport={width:390,height:844},dpr=3,clipLength=12;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:[
 ...(proxy?['--proxy-server='+proxy]:[]),'--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox',
]});
const shell=promisify(execFile);
const softCadence=frameMs=>Math.round(frameMs*100)/100;
const visibleNote='.video-call-caption,.video-call-human-caption,#clean-call-controls,.call-caption-overlay{visibility:hidden!important}';
const choose=(page,n)=>page.getByRole('button',{name:n,exact:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const median=samples=>[...samples].sort((a,b)=>a-b)[Math.floor(samples.length/2)];
const gap=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
async function pageFor([id,name,gender,hour],url,{probe,video=false,ratio=1}={}){
 const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:video?1:dpr,locale:'uk-UA',
  timezoneId:'UTC',serviceWorkers:'block',ignoreHTTPSErrors:!!proxy});
 const errors=[],asset=new Set(),roomPattern=/\/[^?#]+\.glb(?:\?|$)/i;
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('console',msg=>{if(/shader error|avatar failed|handheld room failed/i.test(msg.text()))errors.push(msg.text())});
 page.on('response',response=>{if(response.ok()&&roomPattern.test(response.url()))asset.add(response.url())});
 if(probe)await page.addInitScript(({hour,ratio})=>{
  Date.prototype.getHours=()=>hour;
  localStorage.setItem('tykho:call-output',JSON.stringify({volume:100,muted:false,subtitles:false}));
  window.__portraitProfileSettings={ratio,fixed:true,split:false,handheldProbe:true};
  window.__callEmotionReviewFrame=(head,canvas)=>{window.__handheldReviewHead=head;window.__handheldVideoFrame?.(canvas);};
 },{hour,ratio});
 else if(mode==='fps')await page.addInitScript(({hour,ratio})=>{
  Date.prototype.getHours=()=>hour;
  window.__portraitProfileSettings={ratio,fixed:true,split:false};
 },{hour,ratio});
 else await page.addInitScript(({hour})=>{
  Date.prototype.getHours=()=>hour;
  localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));
 },{hour});
 try{
  assert((await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000}))?.ok(),id+' entry point failed');
  await choose(page,'Мені є 18').tap({timeout:30000});
  await choose(page,name).tap({timeout:30000});
  const scene=page.locator(`[data-call-companion="${gender}"] [data-avatar-variant="rb"][data-avatar-ready="true"]`);
  const canvas=scene.locator('canvas');
  await expect(canvas).toBeVisible({timeout:60000});
  await expect.poll(()=>scene.locator('.call-portrait-fade').evaluate(el=>el.dataset.posterVisible==='false'&&Number(getComputedStyle(el).opacity)<.01),{timeout:10000}).toBe(true);
  if(mode==='smoke'){
   await expect(scene).toHaveAttribute('data-call-handheld','true',{timeout:35000});
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:handheld-room-ready').length>0,undefined,{timeout:35000});
  }else{
   await expect.poll(()=>canvas.evaluate(x=>x.__callHeadFramed),{timeout:35000}).toBe(true);
   if(probe){
    await expect.poll(()=>canvas.evaluate(x=>x.__callHandheld?.roomReady),{timeout:35000}).toBe(true);
    await page.waitForTimeout(720); // room and optical entrance fade have both completed
   }
  }
  return {page,scene,canvas,errors,asset};
 }catch(error){await page.close();throw error}
}
async function swipe(page,dx,dy){
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 try{
  await touch('touchStart',210,370);
  for(let n=1;n<=10;n++){
   await touch('touchMove',210+dx*n/10,370+dy*n/10);await sleep(20);
  }
  await touch('touchEnd',0,0);
 }finally{await cdp.detach()}
}
function assertClean(errors){assert.deepEqual(errors,[],'Browser page/shader/avatar errors')}
async function deltas(a,b){
 const buf=async x=>(await sharp(x).greyscale().resize(48,104,{fit:'fill'}).raw().toBuffer());
 const [x,y]=await Promise.all([buf(a),buf(b)]);
 return x.reduce((n,value,i)=>n+Math.abs(value-y[i]),0)/x.length;
}
async function liveSmoke(cast){
 const {page,canvas,errors,asset}=await pageFor(cast,candidate);
 try{
  const [id]=cast;
  const cleanUI=await page.addStyleTag({content:visibleNote});
  const before=await canvas.evaluate(c=>c.__callRenderedFrames??0);
  const a=await page.screenshot({scale:'css'});
  await swipe(page,-108,+45);
  await expect.poll(()=>canvas.evaluate(c=>c.__callRenderedFrames??0),{timeout:10000}).toBeGreaterThan(before+6);
  const b=await page.screenshot({scale:'css'});
  const difference=await deltas(a,b);
  assert(difference>2,`${id} swipe did not visibly change the live frame: ${difference.toFixed(2)}`);
  assertClean(errors);
  await cleanUI.evaluate(style=>style.remove());
  await choose(page,'Керування дзвінком').tap();
  await choose(page,'Написати повідомлення').tap();
  await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill('Покажи, будь ласка, кімнату');
  await choose(page,'Надіслати повідомлення').tap();
  await page.waitForFunction(()=>performance.getEntriesByName('tykho:handheld-room-tour-requested').length>0,undefined,{timeout:35000});
  await page.waitForFunction(()=>performance.getEntriesByName('tykho:handheld-room-tour-pointing').length===1,undefined,{timeout:14500});
  const tourDelay=await page.evaluate(()=>performance.getEntriesByName('tykho:handheld-room-tour-pointing')[0].startTime-performance.getEntriesByName('tykho:handheld-room-tour-requested')[0].startTime);
  assert(tourDelay>=2000&&tourDelay<13500,`Pointing and its caption must follow the actual turn, got ${tourDelay}ms`);
  let selfie=false;
  if(revision==='v2'){
   const writeButton=choose(page,'Написати повідомлення');
   if(!await writeButton.isVisible())await choose(page,'Керування дзвінком').tap();
   await writeButton.tap();
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill('Скинь фото');
   await choose(page,'Надіслати повідомлення').tap();
   const preview=page.locator('[data-call-photo-peek=selfie] img');
   await expect(preview).toBeVisible({timeout:15000});
   assert.deepEqual(await preview.evaluate(i=>[i.naturalWidth,i.naturalHeight]),[630,840]);
   selfie=true;
  }
  assertClean(errors);
  const resources=[...asset];
  const room=resources.filter(u=>/room|kitchen|loggia|handheld/i.test(new URL(u).pathname));
  assert(room.length>0,`${id} did not download a room model`);
  if(expectedRoom)assert(room.some(u=>new URL(u).pathname.includes(expectedRoom)),`${id} did not fetch the expected deployed room revision: ${room.join(', ')}`);
  return {cast:id,url:page.url(),room,difference:softCadence(difference),frames:await canvas.evaluate(c=>c.__callRenderedFrames),mark:await page.evaluate(()=>performance.getEntriesByName('tykho:handheld-room-ready').at(-1).startTime),typedTour:true,selfie};
 }finally{await page.close()}
}
async function renderedFps(cast,url,checkRoom){
 const {page,canvas,errors}=await pageFor(cast,url,{probe:checkRoom});
 try{
  const [id]=cast;
  if(checkRoom)await configure(page,'grip',.65);
  await page.waitForTimeout(1000);
  const runs=await canvas.evaluate(async (el,checkRoom)=>{
   const samples=[];
   const poses=[['grip',2.7],['distance',5],['table',2.45],['walk',4.05],['show',3.3]];
   for(let i=0;i<5;i++){
    const [stage,at]=poses[i];
    if(checkRoom){
     const settings=window.__portraitProfileSettings,start=performance.now();
     settings.handheldScenario=stage;
     Object.defineProperty(settings,'handheldAt',{configurable:true,get(){return at+(performance.now()-start)/1000}});
     await new Promise(resolve=>setTimeout(resolve,200));
    }
    const count=el.__callRenderedFrames,start=performance.now();
    await new Promise(resolve=>setTimeout(resolve,1300));
    const duration=performance.now()-start,n=el.__callRenderedFrames-count;
    samples.push({n,ms:duration,fps:n*1000/duration,dpr:el.__callRenderMetrics?.dpr,cpuMs:el.__callRenderMetrics?.renderMs,scenario:checkRoom?el.__callHandheld?.scenario:'baseline',endPose:checkRoom?el.__callHandheld?.stage:'baseline'});
   }
   return samples;
  },checkRoom);
  assert(runs.every(x=>x.dpr===1&&Number.isFinite(x.fps)&&x.fps>0),`${id} invalid matched FPS profile`);
  assertClean(errors);
  return {url,build:await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname).find(path=>/\/assets\/main-[\w-]+\.js$/.test(path))??null),runs:runs.map(x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,typeof v==='number'?softCadence(v):v]))),
   median:softCadence(median(runs.map(x=>x.fps)))};
 }finally{await page.close()}
}
async function fpsFor(cast){
 assert(baseline,'Set REVIEW_BASELINE_URL to an exact main review build');
 const before=await renderedFps(cast,baseline,revision==='v2'),after=await renderedFps(cast,candidate,true);
 // Single-frame quantization is 0.77 FPS in a 1.3s window. A 60 Hz
 // ceiling pair therefore may straddle 60 by a fraction of a frame.
 const withinOneFrame=after.median+.77>=before.median;
 return {cast:cast[0],baselineCommit:process.env.REVIEW_BASELINE_COMMIT??null,before,after,withinOneFrame,roundedMatch:Math.round(after.median)===Math.round(before.median)};
}
async function configure(page,scenario,at){
 await page.evaluate(({scenario,at})=>{
  const settings=window.__portraitProfileSettings;
  settings.handheldScenario=scenario;
  if(at===null)delete settings.handheldAt;
  else settings.handheldAt=at;
 },{scenario,at});
}
function assertScenario(scenario,frames){
 const p=frames.map(f=>f.pose),first=p[0],last=p.at(-1);
 assert(p.every(x=>x.roomReady&&x.camera.every(Number.isFinite)&&x.actor.every(Number.isFinite)&&Math.abs(x.roll)<4),
  scenario+' probe missing room/positions or roll exceeds comfort bounds');
 if(scenario==='grip'){
  assert(first.side<-.7&&p[3].side>.7&&p.some(x=>x.stage==='regrip'),'Grip never switched hands');
 }else if(scenario==='distance'){
  assert(p[1].stage==='near'&&p[2].stage==='wide');
  assert(first.widthDistance-p[1].widthDistance>.07&&p[2].widthDistance-first.widthDistance>.14,'Close/wide composition did not move the lens');
 }else if(scenario==='table'){
  const still=p.filter(x=>x.stage==='table');
  assert(still.length>=2&&gap(still[0].camera,still[1].camera)<.001&&still.every(x=>Math.abs(x.roll)<.01),'Phone did not stabilise on the table');
  assert(still[0].camera[1]<first.camera[1]-.12,'Table lens not visibly lower');
 }else if(scenario==='walk'){
  assert(['standing','walking','sitting','seated'].every(stage=>p.some(x=>x.stage===stage)),'Walk missing narrative stages');
  assert(Math.hypot(first.actor[0]-last.actor[0],first.actor[2]-last.actor[2])>.4,'Avatar did not traverse the room');
  assert(Math.abs(last.windowLight-first.windowLight)>.2,'Walk did not change the local light reaching the companion');
 }else if(scenario==='show'){
  const showing=p.find(x=>x.stage==='showing');
  assert(showing&&gap(showing.target,first.target)>.35&&gap(last.target,first.target)<.22,'Phone did not turn towards the room and return');
 }
}
async function captureFrames(cast,scenario,keyframes,{page,canvas,errors}){
  const frames=[];
  let previous=null;
  for(let i=0;i<keyframes.length;i++){
   const at=keyframes[i];
   await page.evaluate(()=>{
    window.__portraitProfileSettings.holdFirstFrame=false;
    const renderer=window.__handheldReviewHead.renderer;
    if(renderer.getPixelRatio()!==3)renderer.setPixelRatio(3);
   });
   await configure(page,scenario,at);
   const get=()=>canvas.evaluate(c=>({pose:c.__callHandheld,number:c.__callRenderedFrames,backing:[c.width,c.height]}));
   await expect.poll(async()=>{const {pose,backing}=await get();return backing[0]===1170&&backing[1]===2532&&pose?.scenario===scenario&&Math.abs(pose.elapsed-at)<.025},{timeout:18000}).toBe(true);
   await page.evaluate(()=>{window.__portraitProfileSettings.holdFirstFrame=true});
   const image=await page.screenshot({scale:'device',timeout:25000});
   const state=await get();
   const webp=await sharp(image).webp({quality:79}).toBuffer({resolveWithObject:true});
   const file=`${cast[0]}-${scenario}-${String(i+1).padStart(2,'0')}.webp`;
   assert.deepEqual([webp.info.width,webp.info.height],[1170,2532]);
   assert.deepEqual(state.backing,[1170,2532],file+' used a lower-resolution canvas');
   const delta=previous?softCadence(await deltas(previous,image)):null;
   previous=image;
   await writeFile(join(output,file),webp.data);
   frames.push({file,at,delta,bytes:webp.info.size,...state});
  }
  assertScenario(scenario,frames);
  assert(frames.some(f=>f.delta>1),`${cast[0]} ${scenario} has no visible frame change`);
  assertClean(errors);
  return frames;
}

async function captureClip(cast,scenario,{page,canvas,errors}){
 // Capture each actual rendered WebGL frame via WebCodecs immediately after
 // renderer draw, before the browser invalidates its drawing buffer. Fixed
 // scenario times remove headless/compositor jitter without interpolating
 // or duplicating frames. Localhost is a secure WebCodecs context.
 const spec={scenario,...viewport,duration:clipLength,fps:24,timeout:Number(process.env.REVIEW_CLIP_TIMEOUT||45000)};
 assert(Number.isFinite(spec.timeout)&&spec.timeout>=45000);
 const clip=await page.evaluate(async({scenario,width,height,duration,fps,timeout})=>{
  const settings=window.__portraitProfileSettings;
  const outputs=[];
  const config={codec:'vp09.00.10.08',width,height,bitrate:390000,framerate:fps,latencyMode:'quality'};
  if(!globalThis.VideoEncoder||!(await VideoEncoder.isConfigSupported(config)).supported)
   throw Error('This Chromium does not support WebCodecs VP9 encoding');
  let error;
  const encoder=new VideoEncoder({output(chunk){
   const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);
   outputs.push({timestamp:chunk.timestamp,type:chunk.type,data:btoa(String.fromCharCode(...bytes))});
  },error(e){error=e}});
  encoder.configure(config);
  const total=duration*fps;
  let index=0,first,last;
  try{
   await new Promise((resolve,reject)=>{
    const wait=setTimeout(()=>reject(Error('Timed out waiting for live WebGL frames ('+index+'/'+total+')')),timeout);
    settings.handheldScenario=scenario;
    settings.handheldAt=0;
    window.__handheldVideoFrame=canvas=>{
     if(error){clearTimeout(wait);reject(error);return}
     const pose=canvas.__callHandheld;
     if(pose?.scenario!==scenario||Math.abs(pose.elapsed-index/fps)>.001||encoder.encodeQueueSize>8)return;
     try{
      if(canvas.width!==width||canvas.height!==height)
       throw Error('Unexpected WebGL video dimensions '+[canvas.width,canvas.height]);
      const frame=new VideoFrame(canvas,{timestamp:Math.round(index*1e6/fps),duration:Math.round(1e6/fps)});
      try{encoder.encode(frame,{keyFrame:index%48===0})}finally{frame.close()}
      if(!first)first=pose;
      last=pose;
      index++;
      if(index===total){
       delete window.__handheldVideoFrame;
       clearTimeout(wait);
       resolve();
      }else settings.handheldAt=index/fps;
     }catch(fault){clearTimeout(wait);reject(fault)}
    };
   });
   await encoder.flush();
   if(error)throw error;
   if(outputs.length!==total)throw Error('Encoded '+outputs.length+'/'+total+' frames');
   return {first,last,frames:outputs};
  }finally{delete window.__handheldVideoFrame;encoder.close()}
 },spec);
 assertClean(errors);
 assert(clip.last.scenario===scenario&&clip.last.elapsed>=clipLength-.05);
 const dir=await mkdtemp(join(tmpdir(),'handheld-clip-'));
 try{
  // IVF wraps the browser's VP9 frames so FFmpeg can copy them losslessly
  // into WebM. Timestamps match the runtime pose at n/24 seconds.
  const header=Buffer.alloc(32);header.write('DKIF');header.writeUInt16LE(32,6);header.write('VP90',8);
  header.writeUInt16LE(viewport.width,12);header.writeUInt16LE(viewport.height,14);header.writeUInt32LE(spec.fps,16);
  header.writeUInt32LE(1,20);header.writeUInt32LE(clip.frames.length,24);
  const coded=clip.frames.flatMap(frame=>{
   const bytes=Buffer.from(frame.data,'base64'),stamp=Buffer.alloc(12);
   stamp.writeUInt32LE(bytes.length);stamp.writeBigUInt64LE(BigInt(Math.round(frame.timestamp*spec.fps/1e6)),4);
   return [stamp,bytes];
  });
  const raw=join(dir,'capture.ivf');
  await writeFile(raw,Buffer.concat([header,...coded]));
  const file=cast[0]+'-'+scenario+'.webm',absolute=join(output,file);
  await shell('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',raw,'-c:v','copy','-an',absolute]);
  const {stdout}=await shell('ffprobe',['-v','error','-show_entries','format=duration,size:stream=codec_name,width,height,avg_frame_rate',
   '-of','json',absolute]);
  const {format,streams}=JSON.parse(stdout),stream=streams[0];
  assert(+format.duration>=10&&+format.duration<=15);
  assert.deepEqual([stream.codec_name,stream.width,stream.height,stream.avg_frame_rate],['vp9',390,844,'24/1']);
  return {file,duration:+format.duration,bytes:+format.size,stream,webglFrames:clip.frames.length,first:clip.first,last:clip.last};
 }finally{await rm(dir,{recursive:true,force:true})}
}

async function speakingFor(cast){
 const {page,canvas,errors}=await pageFor(cast,candidate,{probe:true});
 try{
  await configure(page,'grip',0);
  const samples=page.evaluate(async()=>{
   const out=[],t0=performance.now();
   while(performance.now()-t0<6500){
    const c=document.querySelector('[data-avatar-variant="rb"] canvas');
    if(c?.__callHandheld)out.push({at:performance.now(),...c.__callHandheld});
    await new Promise(r=>setTimeout(r,40));
   }
   return out;
  });
  await page.waitForTimeout(500);
  await choose(page,'Керування дзвінком').tap();
  const states=await samples;
  const voice=await page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>({...e.detail,at:e.startTime})));
  assert(voice.some(e=>e.source==='bundled'),'No bundled audio started from the real call UI');
  const speaking=states.filter(x=>x.speaking),quiet=states.filter(x=>!x.speaking);
  assert(speaking.length>5&&quiet.length>5,'Speech and quiet state samples required');
  const scale=list=>median(list.map(x=>x.driftScale??x.steadiness).filter(Number.isFinite));
  const quietScale=scale(quiet),speechScale=scale(speaking);
  if(Number.isFinite(quietScale)&&Number.isFinite(speechScale))assert(speechScale<quietScale*.8,'Phone was not steadier during speech');
  assertClean(errors);
  return {cast:cast[0],voice,quietSamples:quiet.length,speakingSamples:speaking.length,quietScale,speechScale};
 }finally{await page.close()}
}
try{
 if(mode!=='smoke')await mkdir(output,{recursive:true});
 for(const cast of casts){
  const [id]=cast;
  if(mode==='smoke'){console.log(JSON.stringify(await liveSmoke(cast)));continue}
  const common={client:'iPhone 13 profile (Chromium SwiftShader emulation, not physical iPhone)',engine:browser.version(),viewport,dpr};
  if(mode==='fps'||mode==='speech'){
   const result=mode==='fps'?await fpsFor(cast):await speakingFor(cast);
   console.log(JSON.stringify(result));
   await writeFile(join(output,`${id}-${mode}.json`),JSON.stringify({...common,...result},null,2)+'\n');
   if(mode==='fps'&&!result.withinOneFrame)process.exitCode=1;
   continue;
  }
  const audit={...common,cast:id,candidate,scenarios:{}};
  // Reuse a single page for each capture type; close the DPR 3 compositor before video.
  for(const kind of media==='both'?['frames','video']:[media]){
   const context=await pageFor(cast,candidate,{probe:true,video:kind==='video'});
   try{
    await context.page.addStyleTag({content:visibleNote});
    for(const [scenario,keyframes] of Object.entries(scenarios)){
   if(scope&&!scope.includes(scenario))continue;
   const result=audit.scenarios[scenario]??={};
   if(kind==='frames')result.frames=await captureFrames(cast,scenario,keyframes,context);
   else result.video=await captureClip(cast,scenario,context);
   console.log(id,scenario,result.frames?.map(f=>[f.at,f.pose.stage,f.delta])??[],result.video?.webglFrames??'');
   await writeFile(join(output,`${id}-capture${media==='both'?'':'-'+media}.json`),JSON.stringify(audit,null,2)+'\n');
    }
   }finally{await context.page.close()}
  }
 }
}finally{await browser.close()}
