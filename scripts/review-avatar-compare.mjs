/** Matched portraits in the actual game render, using a fixed review camera and
 * the native server-clock mouth path. Serve with Vite --mode review. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4245/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/compare');
const variant=process.env.REVIEW_VARIANT||'rb';
assert(['rb','av'].includes(variant));
const viewport={width:390,height:844},dpr=3;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
const report={variant,metrics:{},viewport:[390,844],dpr,client:'Chromium iPhone 13 viewport emulation',frames:[]};
await mkdir(output,{recursive:true});
try {
 for(const [cast,gender] of [['mira','female'],['marko','male']]){
  const context=await browser.newContext({...devices['iPhone 13'], viewport, screen:viewport,
   deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',message=>{if(/(?:avatar failed|THREE.WebGLProgram: Shader Error)/i.test(message.text()))errors.push(message.text())});
  await page.addInitScript(cast=>{
   Date.prototype.getHours=()=>12;
   localStorage.setItem('tykho:call-output',JSON.stringify({volume:100,muted:false,subtitles:false}));
   window.__portraitProfileSettings={ratio:1,fixed:true,split:false,idleProbe:true};
  },cast);
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch({maxRetries:2}),source=await response.text();
   const expression=/if\s*\(firstDraw\)\s*bridge\.current\?\.faceTick\(performance\.now\(\)\);/;
   const bridge=/bridge\.current\s*=\s*api\s*;/, draw=/const beforeRender\s*=\s*performance\.now\(\);/;
   assert(bridge.test(source)&&draw.test(source)&&expression.test(source),'Review requires the live call bridge and renderer');
   await route.fulfill({response,body:source.replace(expression,match=>match+`
    if(window.__detail?.shot==='smile'){
      for(const side of ['Left','Right']){
        const m=head.mtAvatar['mouthSmile'+side];
        if(m){m.realtime=.64;m.needsUpdate=true;}
      }
    }
   `).replace(bridge,match=>match+`
    window.__detail={yaw:null,target:null,
      pose(angle,pose){
        const speaking=pose==='speaking';
        this.yaw=angle;this.shot=pose;
        this.target=null;
        if(speaking){
          api.setState('speaking',null,false);
          api.serverStart({track:{visemes:['viseme_aa'],vtimes:[0],vdurations:[1000]},
           clock:()=>.50,durationMs:1000,text:'А',lang:'uk'});
        }else{api.browserEnd();api.setState('idle',pose==='smile'?{mood:'happy'}:null,false);}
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
    if(window.__detail?.yaw!==null&&window.__detail?.yaw!==undefined){
      // Stable, identical framing across variants; screenshot still comes
      // from the native draw path and uses the active room and skinned model.
      const probe=window.__detail;
      head.renderer.domElement.__callCompareSmile=head.getValue('mouthSmileLeft')??0;
      if(!probe.target){
        probe.target=head.objectLeftEye.getWorldPosition(new Vector3())
          .lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5);
        probe.target.y-=.026;
      }
      const theta=probe.yaw*Math.PI/180,radius=1.04;
      head.camera.position.copy(probe.target).add(new Vector3(radius*Math.sin(theta),.009,radius*Math.cos(theta)));
      head.camera.lookAt(probe.target);
      head.camera.updateMatrixWorld();
    }
    `+match)});
  });
  const target=new URL(url);target.searchParams.set('avatar',variant);await page.goto(target.href);
  await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
  await page.evaluate(()=>performance.mark('compare-pick'));
  await page.locator('[data-persona="'+gender+'"]').tap();
  const canvas=page.locator(`[data-avatar-variant="${variant}"][data-avatar-ready="true"] canvas`);
  await expect(canvas).toBeVisible({timeout:45000});
  await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:22000}).toBe(true);
  await page.locator('.talking-head-room:not([data-room-staged])').evaluate(el=>el.decode());
  report.metrics[cast]=await page.evaluate(({cast,variant})=>{
   const mark=name=>performance.getEntriesByName(name)[0]?.startTime;
   const resource=performance.getEntriesByType('resource').find(x=>new URL(x.name).pathname.endsWith('/'+cast+'-'+variant+'.glb'));
   return {firstFrameMs:Math.round(mark('tykho:avatar-first-frame')-mark('compare-pick')), modelReadyMs:Math.round(mark('tykho:avatar-model-ready')-mark('compare-pick')),
     glbBytes:resource?.decodedBodySize, glbRequestMs:resource?Math.round(resource.duration):null};
  },{cast,variant});
  assert(Number.isFinite(report.metrics[cast].firstFrameMs));
  for(const [pose,angle,speaking] of [['front',0,false],['three-quarter',37,false],['speaking',0,true],['smile',0,false]]){
   const start=await page.evaluate(([yaw,v])=>window.__detail.pose(yaw,v),[angle,pose]);
   await page.waitForFunction(({start,speaking,pose,variant})=>{
    const c=document.querySelector(`[data-avatar-variant="${variant}"] canvas`);
    return c?.width===1170&&c.height===2532&&c.__callRenderedFrames>=start+3&&c.__callBlink<.23&&(pose!=='smile'||c.__callFaceLife?.smileLeft>.56||c.__callCompareSmile>.56)&&
     (speaking?c.__callMouthProbe?.viseme==='aa'&&c.__callMouthProbe.open>.58:c.__callMouthProbe?.open<.08);
   },{start,speaking,pose,variant},{timeout:20000});
   const state=await page.evaluate(()=>window.__detail.pause());
   let png;
   try{png=await page.screenshot({scale:'device',timeout:30000});}
   finally{await page.evaluate(()=>window.__detail.resume());}
   const file=cast+'-'+pose+'-'+variant+'.webp';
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
 await writeFile(resolve(output,variant+'-audit.json'),JSON.stringify(report,null,2)+'\n');
} finally { await browser.close(); }
