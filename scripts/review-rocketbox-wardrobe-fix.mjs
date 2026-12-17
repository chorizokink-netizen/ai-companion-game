/** Real mobile call capture. Start Vite with --mode review. POSTER_OUTPUT is optional. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4287/';
const gallery=process.env.REVIEW_OUTPUT||'status/review/wardrobe-fix';
const posters=process.env.POSTER_OUTPUT;
const viewport={width:390,height:844},dpr=3,report={viewport:[390,844],dpr,frames:[]};
await mkdir(gallery,{recursive:true});
if(posters)await mkdir(posters,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try {
 for(const [cast,gender,key] of [['mira','female','linen'],['marko','male','check']]){
  const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  const faults=[],textures=[],models=new Set();
  page.on('pageerror',e=>{faults.push(String(e));console.error(e)});
  page.on('console',m=>{if(['warning','error'].includes(m.type()))console.error(m.text())});
  page.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(path.includes('/avatars/wardrobe-rb/'))textures.push(path.split('/').at(-1));
   if(path.includes('/avatars/')&&path.endsWith('.glb'))models.add(path.split('/').at(-1));
  });
  await page.addInitScript(()=>{
   Date.prototype.getHours=()=>12;
   localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));
   window.__portraitProfileSettings={ratio:1,fixed:true,split:false,idleProbe:true,phoneCamera:true};
   const s=window.__outfitFrame={head:null,arm:false};
   window.__callEmotionReviewFrame=(head,canvas)=>{
    s.head=head;
    if(s.arm&&canvas.width===1170&&(canvas.__callBlink??0)<.17&&(canvas.__callMouthProbe?.open??0)<.10){
     s.arm=false;s.draw=canvas.__callRenderedFrames;
     if(s.poster)s.foreground=canvas.toDataURL('image/png');
     head.stop();
    }
   };
  });
  // Only the local review renderer is instrumented. Rotate the skinned Head
  // inside the mocap draw, then restore its pose and native lens transform.
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch({maxRetries:2}),source=await response.text();
   const draw=/const renderScene\s*=\s*\(\)\s*=>\s*fxaa\.draw\(draw,\s*head\.scene\);/;
   assert(draw.test(source),'Review requires the live call draw');
   await route.fulfill({response,body:source.replace(draw,`
    const renderScene=()=>{
     const s=window.__outfitFrame;
     if(!s?.arm)return fxaa.draw(draw,head.scene);
     const bone=head.objectHead, original=bone.quaternion.clone();
     const half=s.turn*Math.PI/360, yaw=original.clone().set(0,Math.sin(half),0,Math.cos(half));
     const parent=bone.parent.getWorldQuaternion(original.clone());
     bone.quaternion.premultiply(parent.clone().invert().multiply(yaw).multiply(parent));
     const measured=bone.quaternion.clone().multiply(original.clone().invert());
     s.drawnYaw=Math.sign(s.turn)*2*Math.acos(Math.min(1,Math.abs(measured.w)))*180/Math.PI;
     bone.updateWorldMatrix(false,true);
     const camera=head.camera, position=camera.position.clone(), rotation=camera.quaternion.clone();
     const target=head.controls.target, theta=s.angle*Math.PI/180;
     if(theta){camera.position.sub(target).applyAxisAngle(new Vector3(0,1,0),theta).add(target);camera.lookAt(target);camera.updateMatrixWorld(true);}
     try{return fxaa.draw(draw,head.scene);}
     finally{
      camera.position.copy(position);camera.quaternion.copy(rotation);camera.updateMatrixWorld(true);
      bone.quaternion.copy(original);bone.updateWorldMatrix(false,true);
     }
    };
   `)});
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(url);
  await button('Мені є 18').tap();
  await page.locator('[data-persona="'+gender+'"]').tap();
  const stage=page.locator('[data-avatar-variant=rb][data-avatar-ready=true]');
  const canvas=stage.locator('canvas');
  try{await expect(canvas).toBeVisible({timeout:28000});}catch(e){console.error(await page.locator('body').innerText());throw e;}
  await expect.poll(()=>canvas.evaluate(x=>x.__callHeadFramed),{timeout:32000}).toBe(true);
  await page.locator('.talking-head-room:not([data-room-staged])').evaluate(x=>x.decode());
  await expect(stage).toHaveAttribute('data-call-top','tee');
  assert.deepEqual(textures,[]);
  await button('Керування дзвінком').tap();
  await button('Одяг').tap();
  const option=page.locator('[data-call-top-option="'+key+'"]');
  await option.tap();
  await expect(stage).toHaveAttribute('data-call-top',key,{timeout:15000});
  await expect(option).toHaveAttribute('aria-pressed','true');
  for(const [pose,angle,turn] of [['front',0,0],['three-quarter',17,-25]]){
   await page.evaluate(({angle,turn,poster})=>{
    const s=window.__outfitFrame;
    Object.assign(s,{angle,turn,poster,foreground:null});
    s.head.renderer.setPixelRatio(3);s.arm=true;
   },{angle,turn,poster:!!posters&&pose==='front'});
   await page.waitForFunction(()=>window.__outfitFrame.arm===false,undefined,{timeout:30000});
   const shot=await page.evaluate(()=>{
    const s=window.__outfitFrame,c=s.head.renderer.domElement;
    return {foreground:s.foreground,draw:s.draw,dimensions:[c.width,c.height],headTurn:s.drawnYaw};
   });
   assert.deepEqual(shot.dimensions,[1170,2532]);
   assert(Math.abs(shot.headTurn-turn)<.03);
   let png;
   try{png=await page.screenshot({scale:'device',style:'.video-call-caption,.video-call-human-caption,#clean-call-controls{visibility:hidden!important}'});}
   finally{await page.evaluate(()=>{const h=window.__outfitFrame.head;h.renderer.setPixelRatio(1);h.start()});}
   if(shot.foreground){
    const rgba=Buffer.from(shot.foreground.split(',')[1],'base64'),stats=await sharp(rgba).stats();
    assert(stats.channels[3].max>250&&stats.channels[3].min===0);
    await sharp(rgba).resize(600,1298).webp({quality:83,alphaQuality:94}).toFile(posters+'/'+cast+'-'+key+'.webp');
   }
   const frame=await sharp(png).webp({quality:84}).toBuffer({resolveWithObject:true}),file=cast+'-'+pose+'.webp';
   assert.deepEqual([frame.info.width,frame.info.height],shot.dimensions);
   await writeFile(gallery+'/'+file,frame.data);
   report.frames.push({file,key,cameraYaw:angle,headTurn:shot.headTurn,draw:shot.draw,
    dimensions:shot.dimensions,requests:[...textures],models:[...models],sha256:createHash('sha256').update(frame.data).digest('hex')});
   console.log(file,shot.headTurn,frame.info.size);
  }
  assert.deepEqual(textures,[cast+'-'+key+'.webp']);
  assert.deepEqual([...models],[cast+'-rb.glb']);
  assert.deepEqual(faults,[]);
  await page.close();
 }
 await writeFile(gallery+'/capture-audit.json',JSON.stringify(report,null,2)+'\n');
}finally{await browser.close()}
