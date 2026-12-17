/** Actual call-menu capture and foreground poster extraction. Vite --mode review. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4283/';
const gallery=process.env.REVIEW_OUTPUT||'status/review/wardrobe-rb';
const posters=process.env.POSTER_OUTPUT||'public/posters/rocketbox-wardrobe';
const viewport={width:390,height:844},dpr=3;
const report={client:'iPhone 13 viewport emulation (Chromium)',viewport:[390,844],dpr,casts:{}};
const castData=[['mira','female','Міра',['tee','forest','linen']],['marko','male','Марко',['tee','charcoal','check']]];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
await mkdir(gallery,{recursive:true});await mkdir(posters,{recursive:true});
try{
 for(const [cast,gender,name,dayLooks] of castData.filter(([cast])=>!process.env.CAST||process.env.CAST===cast)){
  report.casts[cast]={};
  for(const light of [12,23].filter(h=>!process.env.HOUR||Number(process.env.HOUR)===h)){
   const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
   const b=name=>page.getByRole('button',{name,exact:true});
   const faults=[],textures=[],models=new Set();
   page.on('pageerror',e=>{faults.push(String(e));console.error(e)});
   page.on('console',m=>{if(/shader error|avatar failed/i.test(m.text())){faults.push(m.text());console.error(m.text())}});
   page.on('request',r=>{
     const u=new URL(r.url());
     if(u.pathname.includes('/avatars/wardrobe-rb/'))textures.push(u.pathname.split('/').at(-1));
     if(u.pathname.endsWith('.glb')&&u.pathname.includes('/avatars/'))models.add(u.pathname.split('/').at(-1));
   });
   await page.addInitScript(hour=>{
    Date.prototype.getHours=()=>hour;
    localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));
    window.__portraitProfileSettings={ratio:1,fixed:true,split:false,idleProbe:true,phoneCamera:true};
    const s=window.__outfitFrame={head:null,arm:false};
    window.__callEmotionReviewFrame=(head,canvas,node,now)=>{
      s.head=head;
      if(s.arm&&canvas.width===1170&&(canvas.__callBlink??0)<.17&&(canvas.__callMouthProbe?.open??0)<.10){
        s.arm=false;s.first=null;
        if(!s.fast){s.foreground=canvas.toDataURL('image/png');s.draw=canvas.__callRenderedFrames;}
        head.stop();
      }
    };
   },light);
   await page.goto(url);
   await b('Мені є 18').tap();
   await b(name).tap();
   const stage=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"]');
   const c=stage.locator('canvas');
   const controls=page.locator('#clean-call-controls'),surface=b('Керування дзвінком');
   await expect(c).toBeVisible({timeout:65000});
   await expect.poll(()=>c.evaluate(x=>x.__callHeadFramed),{timeout:32000}).toBe(true);
   await page.locator('.talking-head-room:not([data-room-staged])').evaluate(x=>x.decode());
   await expect(stage).toHaveAttribute('data-call-top',light===23?'lounge':'tee');
   if(light!==23)assert.deepEqual(textures,[]);
   for(const key of light===23?['lounge']:dayLooks){
    const from=textures.length;
    if(await stage.getAttribute('data-call-top')!==key){
     if(!await controls.isVisible())await surface.tap();
     if(!await page.locator('#call-wardrobe').isVisible())await b('Одяг').tap();
     await page.locator('[data-call-top-option="'+key+'"]').tap();
     await expect(stage).toHaveAttribute('data-call-top',key,{timeout:15000});
     await expect(page.locator('[data-call-top-option="'+key+'"]')).toHaveAttribute('aria-pressed','true');
     assert.deepEqual(textures.slice(from),[cast+'-'+key+'.webp']);
    }
    await page.evaluate(fast=>{
     const s=window.__outfitFrame;s.fast=fast;s.foreground=null;
     s.head.renderer.setPixelRatio(3);s.arm=true;
    },key==='tee');
    await page.waitForFunction(()=>window.__outfitFrame.arm===false,undefined,{timeout:30000});
    const shot=await page.evaluate(()=>{
     const s=window.__outfitFrame,c=s.head.renderer.domElement;
     return {foreground:s.foreground,draw:c.__callRenderedFrames,dimensions:[c.width,c.height]};
    });
    let encoded;
    try{encoded=await page.screenshot({scale:'device',style:`
     .video-call-caption,.video-call-human-caption,#clean-call-controls{visibility:hidden!important}
    `});}finally{await page.evaluate(()=>{const h=window.__outfitFrame.head;h.renderer.setPixelRatio(1);h.start()});}
    const image=await sharp(encoded).webp({quality:82}).toBuffer({resolveWithObject:true});
    assert.deepEqual([image.info.width,image.info.height],[1170,2532]);
    assert.deepEqual(shot.dimensions,[1170,2532]);
    const file=cast+'-'+key+'.webp';
    if(shot.foreground){
     const alpha=Buffer.from(shot.foreground.split(',')[1],'base64');
     const stats=await sharp(alpha).stats();
     assert.equal(stats.isOpaque,false);
     assert(stats.channels[3].max>250&&stats.channels[3].min===0);
     await sharp(alpha).resize(600,1298).webp({quality:83,alphaQuality:94}).toFile(posters+'/'+file);
    }
    await writeFile(gallery+'/'+file,image.data);
    report.casts[cast][key]={file,draw:shot.draw,dimensions:shot.dimensions,requests:[...textures],models:[...models],sha256:createHash('sha256').update(image.data).digest('hex')};
    assert.deepEqual([...models],[cast+'-rb.glb']);
    console.log(cast,key,'texture',textures.at(-1),image.info.size);
    await writeFile(gallery+'/capture-audit.json',JSON.stringify(report,null,2)+'\n');
   }
   if(light===23)assert.deepEqual(textures,[cast+'-lounge.webp']);
   else assert.deepEqual(textures,dayLooks.slice(1).map(key=>cast+'-'+key+'.webp'));
   assert.deepEqual(faults,[]);
   await page.close();
  }
 }
}finally{await browser.close()}
