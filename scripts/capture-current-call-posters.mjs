/** Capture the actual call’s first displayed frame for all 72 room/time/wardrobe combinations.
 * Build Vite --mode review and serve dist with scripts/review-server.mjs, then run this script.
 * The review-only first-frame hold freezes the gameplay canvas; no art is composited here.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {callRooms,callBackdrop} from '../src/call-backdrop.js';
import {callTops} from '../src/call-top-options.js';
import {callHairstyles} from '../src/call-hair-catalog.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4192/ai-companion-game/';
const posters=resolve(process.env.REVIEW_POSTERS||'public/posters');
const review=resolve(process.env.REVIEW_OUTPUT||'status/review/current-call-posters');
const viewport={width:390,height:844},dpr=2,limit=45_000;
const castLooks={mira:{gender:'female',label:'Міра'},marko:{gender:'male',label:'Марко'}};
const examples=new Set();
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(posters,{recursive:true});
await mkdir(review,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});

async function captureLook(cast,gender,label,top,hair,roomId,hour){
 const backdrop=callBackdrop(gender,hour,roomId);
 const page=await browser.newPage({...devices['iPhone 13'],viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[],modelResponses=new Set();
 try{
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('response',response=>{
   if(response.ok()&&new URL(response.url()).pathname.endsWith('/avatars/'+cast+'.glb'))
    modelResponses.add(response.url());
  });
  page.on('console',message=>{
   if(/could not load|could not attach|avatar failed/i.test(message.text())||
      message.type()==='error'&&/shader|WebGL/i.test(message.text()))errors.push(message.text());
  });
  await page.clock.setFixedTime(new Date('2026-12-17T'+hour+':00:00Z'));
  await page.addInitScript(({gender,top,hair,roomId})=>{
   localStorage.setItem('tykho:call-room:'+gender,roomId);
   localStorage.setItem('tykho:call-top:'+gender,top);
   if(hair==='default')localStorage.removeItem('tykho:call-hair:'+gender);
   else localStorage.setItem('tykho:call-hair:'+gender,hair);
   let seed=60129031;
   Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
   window.__portraitProfileSettings={ratio:2,fixed:true,holdFirstFrame:true};
  },{gender,top,hair,roomId});
  await page.goto(url);
  const model=await page.evaluate(gender=>{
   const value=JSON.parse(document.getElementById('boot-plan').textContent).callModels[gender];
   return new URL(value,document.baseURI).href;
  },gender);
  assert.match(new URL(model).search,/^\?v=[a-f0-9]{12}$/,'baked release model required');
  const named=name=>page.getByRole('button',{name,exact:true});
  await named('Мені є 18').tap();
  await named(label).tap();
  const surface=page.locator(`[data-call-backdrop="${backdrop.id}"][data-call-top="${top}"][data-call-hair="${hair}"][data-avatar-ready="true"]`);
  const canvas=surface.locator('canvas');
  await expect(canvas).toBeVisible({timeout:45000});
  const first=await canvas.evaluate(canvas=>({
   frames:canvas.__callRenderedFrames,backing:[canvas.width,canvas.height],dpr:devicePixelRatio,
  }));
  assert.equal(first.frames,1);assert.equal(first.dpr,dpr);
  assert(modelResponses.has(model),'versioned release model did not load');
  assert.deepEqual(first.backing,[viewport.width*dpr,viewport.height*dpr]);
  const room=surface.locator('img.talking-head-room');
  await room.evaluate(image=>image.decode());
  const roomUrl=await room.evaluate(image=>new URL(image.currentSrc).pathname);
  const pixels=await surface.screenshot({type:'png',scale:'device',style:`
   .video-call--active > :not(.video-call-picture),
   .video-call-surface,
   .call-portrait { visibility:hidden!important }
  `});
  assert.equal(await canvas.evaluate(canvas=>canvas.__callRenderedFrames),1);
  const raw=await sharp(pixels).metadata();
  assert.deepEqual([raw.width,raw.height],first.backing);
  const resized=sharp(pixels).resize(viewport.width,viewport.height,{kernel:'lanczos3'});
  let webp,quality=95;
  for(;quality>=70;quality-=3){
   webp=await resized.clone().webp({quality,effort:6}).toBuffer();
   if(webp.length<=limit)break;
  }
  assert(webp.length<=limit,'WebP budget exceeded');
  assert.deepEqual(errors,[]);
  const info=await sharp(webp).metadata();
  assert.deepEqual([info.width,info.height,info.format],[viewport.width,viewport.height,'webp']);
  assert(!info.hasAlpha,'room composite should be opaque');
  const key=`${backdrop.id}-${top}-${hair}`,name=key+'.webp',file=resolve(posters,name);
  await writeFile(file,webp);
  if(examples.has(key))await copyFile(file,resolve(review,'poster-'+name));
  console.log(name,webp.length);
  return [name,{bytes:webp.length,quality,sha256:sha(webp),first,room:roomUrl,model:new URL(model).pathname+new URL(model).search}];
 }finally{await page.close();}
}
async function captureCast(cast,{gender,label}){
 const images={};
 for(const room of callRooms[gender])for(const hour of [12,19])for(const top of Object.keys(callTops[gender])){
  for(const hair of ['default',...callHairstyles[gender].map(look=>look.id)]){
   const [key,data]=await captureLook(cast,gender,label,top,hair,room.id,hour);
   images[key]=data;
  }
 }
 return {gender,images};
}
try{
 const captures=Object.fromEntries(await Promise.all(Object.entries(castLooks).map(async([cast,look])=>
   [cast,await captureCast(cast,look)])));
 const total=Object.values(captures).flatMap(cast=>Object.values(cast.images));
 assert.equal(total.length,72);
 assert.equal(new Set(total.map(image=>image.sha256)).size,72,'look renders must all be distinct');
 await writeFile(resolve(review,'poster-capture.json'),JSON.stringify({
  viewport,dpr,bytesPerPosterMax:limit,hoursUTC:[12,19],captures,
 },null,2)+'\n');
}finally{await browser.close();}
