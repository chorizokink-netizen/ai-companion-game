import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,devices,expect,webkit} from '@playwright/test';
import sharp from 'sharp';

const isWebKit=process.env.QA_ENGINE==='webkit';
const browser=await (isWebKit?webkit:chromium).launch(isWebKit?{}:{
 executablePath:process.env.CHROMIUM,
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const urls={before:process.env.FACES_BEFORE??'http://127.0.0.1:4197/ai-companion-game/',
 after:process.env.FACES_AFTER??'http://127.0.0.1:4198/ai-companion-game/'};
const folder=process.env.FACES_OUTPUT??'status/review/faces-realism', labels=process.argv.slice(2);
const hide='.video-call--active > :not(.video-call-picture), .video-call-surface, .call-portrait {visibility:hidden!important}';
async function sample(gender,label,photo){
 const page=await browser.newPage({...devices['iPhone 13'],defaultBrowserType:isWebKit?'webkit':'chromium',
  viewport:{width:390,height:844},deviceScaleFactor:3,timezoneId:'UTC',locale:'uk-UA',serviceWorkers:'block'});
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(/avatar failed|THREE.WebGLProgram: Shader Error/i.test(m.text())) errors.push(m.text());});
 try{
  await page.clock.setFixedTime(new Date(process.env.FACES_DAY==='1'?'2026-12-17T12:00:00Z':'2026-12-17T19:00:00Z'));
  await page.addInitScript(({gender,photo})=>{
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
   let seed=60129031;
   Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
   window.__portraitProfileSettings={ratio:photo?3:1.5,fixed:true,holdFirstFrame:photo,roomProbe:true};
  },{gender,photo});
  await page.goto(urls[label],{waitUntil:'domcontentloaded'});
  const scene=page.locator('[data-avatar-ready="true"]'),canvas=scene.locator('canvas');
  await expect(canvas).toBeVisible({timeout:45000});
  if(photo){
   await scene.locator('img.talking-head-room').evaluate(el=>el.decode());
   assert.deepEqual(await canvas.evaluate(n=>[n.width,n.height,devicePixelRatio,n.__callRenderedFrames]),[1170,2532,3,1]);
   await canvas.evaluate(n=>n.__roomClose());
   const shot=await scene.screenshot({type:'png',scale:'device',style:hide});
   const meta=await sharp(shot).metadata();
   assert.deepEqual([meta.width,meta.height],[1170,2532]);
   const cast=gender==='male'?'marko':'mira';
   await sharp(shot).jpeg({quality:91,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(folder+'/'+cast+'-'+label+'@3x.jpg');
   if(label==='after'){
    // Native-pixel crop from the same real call frame, keeping both irises,
    // the complete upper/lower lash lines, and the brow cards.
    const top=cast==='mira'?846:830;
    await sharp(folder+'/'+cast+'-after@3x.jpg').extract({left:226,top,width:730,height:365})
       .jpeg({quality:94,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(folder+'/'+cast+'-eyes@3x.jpg');
   }
   assert.deepEqual(errors,[]);
   console.log(cast,label,meta.width,meta.height);
   return;
  }
  await page.waitForTimeout(6500);
  const perf=await canvas.evaluate(async n=>{
   const t=performance.now(), f=n.__callRenderedFrames;
   await new Promise(resolve=>setTimeout(resolve,4500));
   return {fps:(n.__callRenderedFrames-f)*1000/(performance.now()-t),dpr:n.__callRenderMetrics.dpr};
  });
  assert.equal(perf.dpr,1.5);
  assert.deepEqual(errors,[]);
  console.log(gender,label,perf);
  return perf;
 }finally{await page.close();}
}
try{
 if(labels[0]==='perf'){
  const output={engine:isWebKit?'WebKit software renderer':'Chromium SwiftShader',viewport:[390,844],portraitDpr:1.5,cast:{}};
  for(const gender of ['female','male']){
   const set={before:[],after:[]};
   for(const label of ['before','after','after','before'])set[label].push(await sample(gender,label,false));
   const mean=r=>r.reduce((n,x)=>n+x.fps,0)/r.length;
   output.cast[gender]={...set,beforeFps:mean(set.before),afterFps:mean(set.after)};
  }
  await writeFile(folder+'/performance.json',JSON.stringify(output,null,2)+'\n');
 }else for(const label of labels)for(const cast of ['female','male'])await sample(cast,label,true);
}finally{await browser.close();}
