/** Matched face-and-clothing portraits in the actual game render, using a fixed review camera. Serve with Vite --mode review. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4245/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/cloth-sharp');
const variant='rb';
const finish=process.env.REVIEW_FINISH||'after';
assert(['before','after'].includes(finish));
const viewport={width:390,height:844},dpr=3;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
const report={finish,variant,viewport:[390,844],dpr,client:'Chromium iPhone 13 viewport emulation',frames:[]};
await mkdir(output,{recursive:true});
try {
 for(const [cast,gender] of [['mira','female'],['marko','male']]){
  const context=await browser.newContext({...devices['iPhone 13'], viewport, screen:viewport,
   deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',err=>{errors.push(String(err));console.error('page error',String(err));});
  page.on('requestfailed',q=>console.error('failed request',q.url(),q.failure()));
  page.on('response',r=>{if(r.status()>=400)console.error('http failure',r.status(),r.url());});
  page.on('console',message=>{if(/(?:avatar failed|THREE.WebGLProgram: Shader Error)/i.test(message.text()))errors.push(message.text())});
  await page.addInitScript(cast=>{
   Date.prototype.getHours=()=>cast==='mira'?12:19;
   localStorage.setItem('tykho:call-output',JSON.stringify({volume:100,muted:false,subtitles:false}));
   window.__portraitProfileSettings={ratio:1,fixed:true,split:false,idleProbe:true};
  },cast);
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch({maxRetries:2}),source=await response.text();
   const bridge=/bridge\.current\s*=\s*api\s*;/, draw=/const beforeRender\s*=\s*performance\.now\(\);/;
   assert(bridge.test(source)&&draw.test(source),'Review requires the live call bridge and renderer');
   await route.fulfill({response,body:source.replace(bridge,match=>match+`
    window.__clothReview={yaw:null,target:null,
      pose(angle){
        this.yaw=angle;
        this.target=null;
        api.browserEnd();api.setState('idle',null,false);
        const canvas=head.renderer.domElement;
        head.renderer.setPixelRatio(3);
        return canvas.__callRenderedFrames;
      },
      pause(){
        head.stop();
        const c=head.renderer.domElement;
        return {width:c.width,height:c.height,frame:c.__callRenderedFrames,
          room:node.parentElement.dataset.callBackdrop,mouth:c.__callMouthProbe,blink:c.__callBlink,
          smile:head.getValue('mouthSmileLeft')??0,yaw:this.yaw,motion:c.__callFaceLife?.motion};
      },
      resume(){head.renderer.setPixelRatio(1);head.start();}
    };`).replace(draw,match=>`
    if(window.__clothReview?.yaw!==null&&window.__clothReview?.yaw!==undefined){
      // Stable, identical framing across variants; screenshot still comes
      // from the native draw path and uses the active room and skinned model.
      const probe=window.__clothReview;
      if(!probe.target){
        probe.target=head.objectLeftEye.getWorldPosition(new Vector3())
          .lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5);
        probe.target.y-=.154;
      }
      const theta=probe.yaw*Math.PI/180,radius=1.62;
      head.camera.position.copy(probe.target).add(new Vector3(radius*Math.sin(theta),.009,radius*Math.cos(theta)));
      head.camera.lookAt(probe.target);
      head.camera.updateMatrixWorld();
    }
    `+match)});
  });
  const target=new URL(url);target.searchParams.set('avatar',variant);await page.goto(target.href);
  await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
  try{await page.locator('[data-persona="'+gender+'"]').tap({timeout:15000});}catch(error){console.error('page body',await page.locator('body').innerText());throw error;}
  const canvas=page.locator(`[data-avatar-variant="${variant}"][data-avatar-ready="true"] canvas`);
  await expect(canvas).toBeVisible({timeout:45000});
  await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:22000}).toBe(true);
  await page.locator('.talking-head-room:not([data-room-staged])').evaluate(el=>el.decode());
  for(const [pose,angle] of [['front',0],['three-quarter',29]]){
   const start=await page.evaluate(yaw=>window.__clothReview.pose(yaw),angle);
   await page.waitForFunction(({start,variant})=>{
    const c=document.querySelector(`[data-avatar-variant="${variant}"] canvas`);
    return c?.width===1170&&c.height===2532&&c.__callRenderedFrames>=start+3&&c.__callBlink<.23&&
     c.__callMouthProbe?.open<.08;
   },{start,variant},{timeout:20000});
   const state=await page.evaluate(()=>window.__clothReview.pause());
   let png;
   try{png=await page.screenshot({scale:'device',timeout:30000});}
   finally{await page.evaluate(()=>window.__clothReview.resume());}
   const file=cast+'-'+pose+'-'+finish+'.webp';
   const image=await sharp(png).webp({quality:81}).toBuffer({resolveWithObject:true});
   assert.deepEqual([image.info.width,image.info.height],[1170,2532]);
   assert.deepEqual([state.width,state.height],[1170,2532]);
   await writeFile(resolve(output,file),image.data);
   report.frames.push({file,...state,bytes:image.info.size,sha256:createHash('sha256').update(image.data).digest('hex')});
   console.log(file,image.info.size);
  }
  assert.deepEqual(errors,[]);
  await context.close();
 }
 assert(new Set(report.frames.map(x=>x.sha256)).size===report.frames.length);
 await writeFile(resolve(output,finish+'-audit.json'),JSON.stringify(report,null,2)+'\n');
} finally { await browser.close(); }
