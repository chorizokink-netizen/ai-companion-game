/** Review the two real call rooms in mobile Chromium; no image mocks. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {callBackdrop} from '../src/call-backdrop.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/backgrounds');
const avatars=process.env.REVIEW_ASSETS;
const profiles=JSON.parse(await readFile(new URL('../public/backgrounds/lighting.json',import.meta.url)));
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const evidence={viewport:[390,844],devicePixelRatio:3,variants:{}};
try{
 for(const [cast,label] of [['mira','Міра'],['marko','Марко']]){
  for(const [variant,hour] of [['day',12],['evening',19]]){
   if(process.env.REVIEW_CAST&&cast!==process.env.REVIEW_CAST)continue;
   if(process.env.REVIEW_VARIANT&&variant!==process.env.REVIEW_VARIANT)continue;
   const file=cast+'-'+variant;
   const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,timezoneId:'UTC',locale:'uk-UA',serviceWorkers:'block'});
   const errors=[];
   const glb=avatars?await readFile(resolve(avatars,cast+'.glb')):null;
   if(glb)await page.route(new RegExp('/avatars/'+cast+'\\.glb(?:\\?.*)?$'),route=>
     route.fulfill({body:glb,contentType:'model/gltf-binary'}));
   const rooms=[];
   const fixed=new Date(`2026-12-16T${hour}:00:00Z`);
   await page.clock.setFixedTime(fixed);
   await page.addInitScript(()=>{window.__portraitProfileSettings={ratio:3,fixed:true};});
   // Freeze one completed game draw before the intro wave or a blink.
   // Review-only response hook; no shipped renderer logic changes.
   await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
     const response=await route.fetch();
     const text=await response.text();
     const mark='performance.mark("tykho:avatar-first-frame");';
     assert.equal(text.split(mark).length,2,'first game draw hook changed');
     const hook=`
       window.__roomAtFirstDraw=!!node.parentElement.querySelector(".talking-head-room")?.naturalWidth;
       head.stop();
       window.__roomReview={
         id:backdrop.id,exposure:head.renderer.toneMappingExposure,rim:roomLight.rim,
         fill:{color:'#'+head.lightAmbient.color.getHexString(),intensity:head.lightAmbient.intensity},
         front:{color:'#'+head.lightDirect.color.getHexString(),intensity:head.lightDirect.intensity,
           direction:head.lightDirect.position.clone().normalize().toArray()},
         close(){
           const camera=head.camera;
           const focus=head.objectLeftEye.getWorldPosition(camera.position.clone())
             .lerp(head.objectRightEye.getWorldPosition(camera.position.clone()),.5);
           focus.y-=.042;
           camera.position.lerp(focus,.30); camera.lookAt(focus); camera.updateMatrixWorld(true);
           fxaa.draw(()=>head.renderer.render(head.scene,camera),head.scene);
         }
       }; `;
     await route.fulfill({response,body:text.replace(mark,mark+hook)});
   });
   page.on('pageerror',err=>errors.push(String(err)));
   page.on('console',message=>{if(message.type()==='error'&&/shader|WebGL/i.test(message.text()))errors.push(message.text())});
   page.on('request',req=>{if(/\/backgrounds\/.*\.webp$/.test(new URL(req.url()).pathname))rooms.push(req.url())});
   const path=callBackdrop(cast==='marko'?'male':'female',hour).large;
   const delivered=page.waitForResponse(r=>r.ok()&&decodeURIComponent(new URL(r.url()).pathname).endsWith('/'+path));
   await page.goto(url);
   assert.deepEqual(rooms,[],'room should not be fetched before the call');
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name:label,exact:true}).tap();
   const surface=page.locator(`[data-call-backdrop="${file}"][data-avatar-ready="true"]`);
   const canvas=surface.locator('canvas');
   await expect(canvas).toBeVisible({timeout:40000});
   const img=surface.locator('img.talking-head-room');
   await img.evaluate(el=>el.decode());
   const packet=await delivered;
   const bytes=await packet.body();
   const source=await img.evaluate(el=>el.currentSrc);
   assert.equal(packet.url(),source);
   assert.equal(new Set(rooms).size,1,'only the selected room/size should transfer');
   const metrics=await canvas.evaluate(el=>({backing:[el.width,el.height],ratio:devicePixelRatio,bands:el.__portraitBands}));
   assert.deepEqual(metrics.backing,[1170,2532]);
   assert.equal(metrics.ratio,3);
   await expect.poll(()=>canvas.evaluate(el=>el.__callRenderedFrames)).toBe(1);
   const lighting=await page.evaluate(()=>JSON.parse(JSON.stringify(window.__roomReview)));
   const expected=profiles[file];
   assert.equal(lighting.id,file);
   assert.equal(lighting.exposure,expected.exposure);
   assert.deepEqual(lighting.fill,expected.fill);
   assert.equal(lighting.front.color,expected.front.color);
   assert.equal(lighting.front.intensity,expected.front.intensity);
   const v=expected.front.direction,l=Math.hypot(...v);
   assert(lighting.front.direction.every((n,i)=>Math.abs(n-v[i]/l)<1e-5),'front light directions must match');
   assert.deepEqual(lighting.rim,{...expected.rim,color:Number.parseInt(expected.rim.color.slice(1),16)});
   const capture=async(tag)=>{
     const full=await surface.screenshot({type:'png',scale:'device',style:`
       .video-call--active > :not(.video-call-picture) { visibility:hidden!important }
       .video-call-surface,.talking-head .call-portrait-fade[data-poster-visible="false"] { visibility:hidden!important }
     `});
     const raw=await sharp(full).metadata();
     assert.deepEqual([raw.width,raw.height],[1170,2532]);
     await sharp(full).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'})
       .toFile(resolve(output,file+tag+'.jpg'));
   };
   await capture('');
   await page.evaluate(()=>window.__roomReview.close());
   await capture('-close-up');
   assert.deepEqual(errors,[]);
   evidence.variants[file]={background:new URL(source).pathname.split('/').pop(),
     bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
     requestedBackgroundFiles:new Set(rooms).size,localHour:hour,
     productionAvatarSha256:glb&&createHash('sha256').update(glb).digest('hex'),
     roomAtFirstDraw:await page.evaluate(()=>window.__roomAtFirstDraw),lighting,closeUpZoomDistance:.70,...metrics};
   console.log(file,JSON.stringify(evidence.variants[file]));
   await page.close();
  }
 }
 await writeFile(resolve(output,'capture.json'),JSON.stringify(evidence,null,2)+'\n');
}finally{await browser.close()}
