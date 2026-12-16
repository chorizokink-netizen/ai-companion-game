/** Review the new call rooms in the real mobile release renderer. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,webkit,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {callBackdrop} from '../src/call-backdrop.js';
import {callPosterPath} from '../src/call-poster.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4197/ai-companion-game/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/rooms-2');
const posters=resolve(process.env.REVIEW_POSTERS||'public/posters');
const capturePosters=process.env.REVIEW_WRITE_POSTERS==='1';
const smoke=process.env.REVIEW_ROOMS_SWITCH==='1';
const viewport={width:390,height:844},dpr=3,backing=[1170,2532];
const profiles=JSON.parse(await readFile(new URL('../public/backgrounds/lighting.json',import.meta.url)));
const casts=[['female','kitchen','Кухня'],['male','loggia','Лоджія']];
const timeFor=hour=>new Date(`2026-12-16T${hour}:00:00Z`);
const useWebKit=process.env.REVIEW_ENGINE==='webkit';
const browser=useWebKit?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const engine=useWebKit?'webkit':'chromium';
const evidence=smoke?{engine,viewport:[390,844]}:{engine,viewport:[390,844],devicePixelRatio:dpr,backing,variants:{}};
const hide='.video-call--active > :not(.video-call-picture), .video-call-surface, .call-portrait{visibility:hidden!important}';
await mkdir(output,{recursive:true});
if(capturePosters)await mkdir(posters,{recursive:true});

function lightingMatches(actual,id){
 const expected=profiles[id];
 assert.equal(actual.exposure,expected.exposure);
 assert.deepEqual(actual.fill,expected.fill);
 assert.deepEqual(actual.rim,{...expected.rim,color:Number.parseInt(expected.rim.color.slice(1),16)});
 assert.equal(actual.front.color,expected.front.color);
 assert.equal(actual.front.intensity,expected.front.intensity);
 const direction=expected.front.direction,length=Math.hypot(...direction);
 assert(actual.front.direction.every((n,i)=>Math.abs(n-direction[i]/length)<1e-5));
}

async function newReviewPage(gender,room,hour,hold){
 const page=await browser.newPage({...devices['iPhone 13'],viewport,deviceScaleFactor:dpr,timezoneId:'UTC',locale:'uk-UA',serviceWorkers:'block'});
 const errors=[],requested=[],paths=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('console',message=>{
  if(/avatar failed|could not load|could not attach/i.test(message.text())||message.type()==='error'&&/shader|WebGL/i.test(message.text()))errors.push(message.text());
 });
 page.on('request',req=>{
  const u=new URL(req.url());
  paths.push(u.pathname);
  if(/\/backgrounds\/.*\.webp$/.test(u.pathname))requested.push(u.href);
 });
 await page.clock.setFixedTime(timeFor(hour));
 await page.addInitScript(({gender,room,hold})=>{
  localStorage.setItem('tykho:age','true');
  localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
  const slot='tykho:call-room:'+gender;
  if(!localStorage.getItem(slot))localStorage.setItem(slot,room);
  let seed=60129031;
  Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  window.__portraitProfileSettings={ratio:hold?3:1.25,fixed:true,holdFirstFrame:hold,roomProbe:true};
 },{gender,room,hold});
 return {page,errors,requested,paths};
}

async function reviewFrame(gender,room,hour){
 const {page,errors,requested,paths}=await newReviewPage(gender,room,hour,true);
 try{
  const result=callBackdrop(gender,hour,room);
  const poster=callPosterPath(gender,'tee',null,hour,room);
  const response=page.waitForResponse(r=>r.ok()&&decodeURIComponent(new URL(r.url()).pathname).endsWith('/'+result.large));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const surface=page.locator(`[data-call-backdrop="${result.id}"][data-call-top="tee"][data-call-hair="default"][data-avatar-ready="true"]`);
  const canvas=surface.locator('canvas');
  await expect(canvas).toBeVisible({timeout:45000});
  const roomImage=surface.locator('img.talking-head-room');
  await roomImage.evaluate(el=>el.decode());
  const imgSrc=await roomImage.evaluate(el=>el.currentSrc);
  const packet=await response;
  assert.equal(imgSrc,packet.url());
  assert.match(new URL(imgSrc).search,/^\?v=[a-f0-9]{12}$/);
  assert.equal(new Set(requested).size,1,'only the current backdrop/size transfers');
  const metrics=await canvas.evaluate(canvas=>({
   backing:[canvas.width,canvas.height],dpr:devicePixelRatio,frames:canvas.__callRenderedFrames,light:canvas.__roomProbe(),
  }));
  assert.deepEqual(metrics.backing,backing);
  assert.equal(metrics.dpr,dpr);assert.equal(metrics.frames,1);
  lightingMatches(metrics.light,result.id);
  const pathEndsWith=(path,suffix)=>decodeURIComponent(path).endsWith('/'+suffix);
  assert.deepEqual([...new Set(paths.filter(path=>path.includes('/posters/')))].map(path=>pathEndsWith(path,poster)),[true]);
  const firstFrame=await surface.screenshot({type:'png',scale:'device',style:hide});
  const size=await sharp(firstFrame).metadata();
  assert.deepEqual([size.width,size.height],backing);
  const frame390=sharp(firstFrame).resize(viewport.width,viewport.height,{kernel:'lanczos3'});
  await frame390.clone().jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(resolve(output,result.id+'.jpg'));
  await canvas.evaluate(canvas=>canvas.__roomClose());
  const close=await surface.screenshot({type:'png',scale:'device',style:hide});
  assert(!close.equals(firstFrame),'close-up must be a separate camera draw');
  await sharp(close).resize(viewport.width,viewport.height,{kernel:'lanczos3'})
    .jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(resolve(output,result.id+'-close-up.jpg'));
  if(capturePosters){
   let bytes;
   for(let q=95;q>=70;q-=3){
    bytes=await frame390.clone().removeAlpha().webp({quality:q,effort:6}).toBuffer();
    if(bytes.length<=60_000)break;
   }
   assert(bytes.length<=60_000);
   await writeFile(resolve(posters,poster.split('/').pop()),bytes);
  }
  const bytes=await readFile(resolve(posters,poster.split('/').pop()));
  const posterMeta=await sharp(bytes).metadata();
  assert.deepEqual([posterMeta.format,posterMeta.width,posterMeta.height,posterMeta.hasAlpha],['webp',390,844,false]);
  let posterMeanError=null;
  if(!capturePosters){
   const fresh=await frame390.clone().removeAlpha().raw().toBuffer(),stored=await sharp(bytes).removeAlpha().raw().toBuffer();
   assert.equal(fresh.length,stored.length);
   posterMeanError=fresh.reduce((sum,c,i)=>sum+Math.abs(c-stored[i]),0)/fresh.length;
   assert(posterMeanError<4,'startup poster must match the first game frame');
  }
  assert.deepEqual(errors,[]);
  evidence.variants[result.id]={background:result.large,backgroundBytes:(await packet.body()).length,hour,...metrics,
    poster,posterBytes:bytes.length,posterSha256:createHash('sha256').update(bytes).digest('hex'),posterMeanError};
  console.log(result.id,bytes.length,posterMeanError??'captured');
 }finally{await page.close();}
}

async function reviewSwitch(gender,room,label){
 console.log('opening switch check',gender);
 const {page,errors,requested}=await newReviewPage(gender,'default',19,false);
 const original=callBackdrop(gender,19),next=callBackdrop(gender,19,room);
 const scene=id=>page.locator(`[data-call-backdrop="${id}"][data-avatar-ready="true"]`);
 const button=name=>page.getByRole('button',{name,exact:true});
 try{
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await expect(scene(original.id).locator('canvas')).toBeVisible({timeout:45000});
  assert.equal(new Set(requested).size,1);
  const old=await scene(original.id).locator('canvas').elementHandle();
  const pattern=new RegExp('/backgrounds/'+next.id+'(?:@3x)?\\.webp(?:\\?.*)?$');
  let release;
  const gate=new Promise(resolve=>release=resolve);
  await page.route(pattern,async route=>{await gate;await route.continue()});
  const primed=page.waitForRequest(request=>pattern.test(request.url()),{timeout:20_000});
  // Attach a handler immediately; a controls failure must not leak the wait.
  void primed.catch(()=>{});
  try{
   await button('Керування дзвінком').press('Enter');
   await button('Кімната').press('Enter');
   await button(label).press('Enter');
   console.log('selected',gender,room);
   await primed;
   await expect(scene(original.id).locator('canvas')).toBeVisible();
   lightingMatches(await old.evaluate(el=>el.__roomProbe()),original.id);
  }finally{release()}
  await expect(scene(next.id).locator('canvas')).toBeVisible({timeout:25000});
  assert(await old.evaluate(el=>el.isConnected),'switch must not replace the live 3D canvas');
  lightingMatches(await old.evaluate(el=>el.__roomProbe()),next.id);
  const switchedFrame=await old.evaluate(el=>el.__callRenderedFrames);
  await expect.poll(()=>old.evaluate(el=>el.__callRenderedFrames)).toBeGreaterThan(switchedFrame);
  assert.equal(new Set(requested).size,2);
  assert.equal(await page.evaluate(sex=>localStorage.getItem('tykho:call-room:'+sex),gender),room);
  await page.unroute(pattern);
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(scene(next.id).locator('canvas')).toBeVisible({timeout:45000});
  const oldPattern=new RegExp('/'+original.regular.slice(0,-5)+'(?:@3x)?\\.webp(?:\\?.*)?$');
  await page.route(oldPattern,route=>route.fulfill({status:404}));
  await button('Керування дзвінком').press('Enter');
  await button('Кімната').press('Enter');
  await page.locator('[data-call-room-option="default"]').press('Enter');
  await expect(page.getByRole('status').filter({hasText:'Не вдалося завантажити кімнату'})).toBeVisible({timeout:12000});
  await expect(scene(next.id).locator('canvas')).toBeVisible();
  assert.equal(await page.evaluate(sex=>localStorage.getItem('tykho:call-room:'+sex),gender),room);
  assert.deepEqual(errors,[]);
  console.log('switch, reload and failed-image fallback',gender,room);
  return {gender,room,activeCanvasPreserved:true,liveFramesContinued:true,previousLightWhileLoading:true,persisted:true,failedImageKeepsRoom:true,pageErrors:errors};
 }finally{await page.close();}
}

try{
 if(smoke)evidence.switches=await Promise.all(casts.map(c=>reviewSwitch(...c)));
 else for(const hour of [12,19])await Promise.all(casts.map(([gender,room])=>reviewFrame(gender,room,hour)));
 await writeFile(resolve(output,smoke?(useWebKit?'switch-webkit.json':'switch.json'):'capture.json'),JSON.stringify(evidence,null,2)+'\n');
}finally{await browser.close();}
