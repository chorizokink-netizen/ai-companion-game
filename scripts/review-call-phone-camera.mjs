/** Matched native 3D call captures. Run Vite in review mode. A single
 * fixture changes reply text, not the production audio or facial rig. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4272/';
const output=process.env.REVIEW_OUTPUT||'status/review/camera-real';
const viewport={width:390,height:844},dpr=3;
const fpsOnly=process.env.REVIEW_FPS_ONLY==='1';
const words={prompt:'У мене вийшло!',line:'Ура! Я справді радію разом із тобою. Це чудова новина!'};
const report={client:'iPhone 13 viewport emulation (Chromium)',viewport:[390,844],dpr,casts:{}};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
await mkdir(output,{recursive:true});
try{
 for(const [cast,gender,light] of [['mira','female',12],['marko','male',20]]){
  report.casts[cast]={};
  for(const on of [false,true]){
   const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
   const b=name=>page.getByRole('button',{name,exact:true});
   const faults=[];
   page.on('pageerror',e=>{faults.push(String(e));console.error(e)});
   page.on('console',m=>{if(/shader error|avatar failed/i.test(m.text())){faults.push(m.text());console.error(m.text())}});
   await page.addInitScript(({light,on})=>{
    Date.prototype.getHours=()=>light;
    localStorage.setItem('tykho:call-output',JSON.stringify({volume:100,muted:false,subtitles:false}));
    window.__portraitProfileSettings={ratio:1,fixed:true,split:false,idleProbe:true,phoneCamera:on};
    const s=window.__phoneReview={head:null,arm:false};
    window.__callEmotionReviewFrame=(head,canvas,node,now)=>{
      s.head=head;
      if(s.arm&&canvas.__callFaceLife?.expression?.kind==='joy'&&canvas.__callFaceLife.smileLeft>.50)s.peakSeen=true;
    };
   },{light,on});
   await page.route(/\/src\/ai\/local-dialog\.js(?:\?.*)?$/,async route=>{
    const response=await route.fetch(),source=await response.text(),marker='reply(input){';
    assert(source.includes(marker));
    const fixture='if(input==='+JSON.stringify(words.prompt)+')return '+JSON.stringify({text:words.line,reaction:{mood:'happy'}})+';';
    await route.fulfill({response,body:source.replace(marker,marker+fixture)});
   });
   await page.goto(url);
   await b('Мені є 18').tap();
   await b(gender==='female'?'Міра':'Марко').tap();
   const c=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas');
   const surface=b('Керування дзвінком'),menu=page.locator('#clean-call-controls');
   await expect(c).toBeVisible({timeout:60000});
   await expect.poll(()=>c.evaluate(x=>x.__callHeadFramed),{timeout:30000}).toBe(true);
   await page.locator('.talking-head-room:not([data-room-staged])').evaluate(x=>x.decode());
   await page.waitForTimeout(1100);
   const fps=await c.evaluate(async (canvas,windows)=>{
    const rates=[];
    for(let i=0;i<windows;i++){
     const n=canvas.__callRenderedFrames,a=performance.now();
     await new Promise(r=>setTimeout(r,1400));
     rates.push(Math.round(10000*(canvas.__callRenderedFrames-n)/(performance.now()-a))/10);
    }return rates;
   },fpsOnly?6:3);
   if(fpsOnly){
    const median=[...fps].sort((a,b)=>a-b);
    const k=median.length/2;
    report.casts[cast][on?'after':'before']={median:(median[k-1]+median[k])/2,fps};
    console.log(cast,on?'after':'before',fps);
    assert.deepEqual(faults,[]);
    await writeFile(output+'/fps-audit.json',JSON.stringify(report,null,2)+'\n');
    await page.close();continue;
   }
   const capture=async (photo,joy=false)=>{
    await page.evaluate(()=>window.__phoneReview.head.renderer.setPixelRatio(3));
    await page.waitForFunction(()=>document.querySelector('[data-avatar-variant="rb"] canvas')?.width===1170);
    if(joy)await page.waitForFunction(()=>window.__phoneReview.peakSeen,undefined,{timeout:60000});
    else await page.waitForTimeout(450);
    const shot=await page.evaluate(()=>{
     const s=window.__phoneReview,c=s.head.renderer.domElement;s.head.stop();
     return {draw:c.__callRenderedFrames,phone:c.__callPhoneCamera,face:c.__callFaceLife,dimensions:[c.width,c.height]};
    });
    let encoded;
    try{encoded=await page.screenshot({scale:'device',style:`
     .video-call-caption,.video-call-human-caption,#clean-call-controls,.call-caption-overlay{visibility:hidden!important}
    `});}finally{await page.evaluate(()=>{const h=window.__phoneReview.head;h.renderer.setPixelRatio(1);h.start()});}
    const image=await sharp(encoded).webp({quality:82}).toBuffer({resolveWithObject:true});
    assert.deepEqual([image.info.width,image.info.height],[1170,2532]);
    assert.deepEqual(shot.dimensions,[1170,2532]);
    assert.equal(Boolean(shot.phone),on);
    if(joy)assert(shot.face.smileLeft>.47);
    const name=cast+'-'+photo+'.webp';await writeFile(output+'/'+name,image.data);
    return {name,...shot,sha256:createHash('sha256').update(image.data).digest('hex')};
   };
   const variant=on?'after':'before';
   report.casts[cast][variant]={fps,frame:await capture(variant)};
   console.log(cast,variant,fps);
   if(on){
    await surface.tap();
    const marks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>e.detail));
    await expect.poll(async()=> (await marks())[0]?.source,{timeout:40000}).toBe('bundled');
    await page.waitForTimeout(4500);
    if(!await menu.isVisible())await surface.tap();
    await b('Написати повідомлення').tap();
    await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(words.prompt);
    await page.evaluate(()=>{window.__phoneReview.arm=true;window.__phoneReview.head.renderer.setPixelRatio(3)});
    await page.waitForFunction(()=>document.querySelector('[data-avatar-variant="rb"] canvas')?.width===1170);
    await b('Надіслати повідомлення').tap();
    report.casts[cast].joy={frame:await capture('joy',true),audio:(await marks()).at(-1)};
    assert.equal(report.casts[cast].joy.audio?.source,'piper');
    console.log(cast,'joy',report.casts[cast].joy.frame.face.smileLeft);
   }
   assert.deepEqual(faults,[]);
   await writeFile(output+'/capture-audit.json',JSON.stringify(report,null,2)+'\n');
   await page.close();
  }
 }
}finally{await browser.close()}
