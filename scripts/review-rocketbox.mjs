import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, devices, expect } from '@playwright/test';
import sharp from 'sharp';
await mkdir('status/review/rocketbox',{recursive:true});
const browser=await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const poses=['front','three-quarter','smile','a','o','m','wave'];
const url='http://127.0.0.1:4197/';
async function shoot(cast,label,variant){
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const urls=[],errs=[];
 page.on('response',r=>{if(r.url().includes('/avatars/')&&r.url().includes('.glb'))urls.push([new URL(r.url()).pathname,r.status()]);});
 page.on('pageerror',e=>errs.push(String(e)));
 page.on('console',m=>{if(/avatar failed|shader error|THREE.WebGLProgram/i.test(m.text()))errs.push(m.text())});
 await page.clock.setFixedTime(new Date('2026-12-17T19:00:00Z'));
 await page.addInitScript(()=>{window.__portraitProfileSettings={ratio:1,fixed:true}});
 await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch(),source=await response.text();
   const marker='bridge.current = api;',entry='function assetPath(sex) {';
   assert.equal(source.split(marker).length,2);assert.equal(source.split(entry).length,2);
   await route.fulfill({response,body:source.replace(entry,entry+`
      if(new URLSearchParams(location.search).get('avatar')==='rb')return 'avatars/'+(sex==='male'?'marko':'mira')+'-rb.glb';
   `).replace(marker,marker+`
     const position=name=>head.armature.getObjectByName(name)?.getWorldPosition(new Vector3());
     let base, rotations;
     window.__rbReview={
       resting:()=>position('RightHand').y<position('Neck').y-.25,
       draw(frame){
         head.stop();
         const c=head.camera;
         base??={p:c.position.clone(),t:head.controls.target.clone()};
         if(!rotations){rotations=new Map();head.armature.traverse(o=>{if(o.isBone)rotations.set(o,o.quaternion.clone())});}
         for(const [bone,q] of rotations)bone.quaternion.copy(q);
         const target={smile:{mouthSmileLeft:.9,mouthSmileRight:.9,cheekSquintLeft:.25,cheekSquintRight:.25},a:{viseme_aa:1},o:{viseme_O:1},m:{viseme_PP:1}}[frame]??{};
         const used=new Set();
         for(const m of head.morphs){
           m.morphTargetInfluences.fill(0);
           for(const [name,value] of Object.entries(target)){
             const i=m.morphTargetDictionary[name];if(i!==undefined){m.morphTargetInfluences[i]=value;used.add(name);}
           }
         }
         if(frame==='wave')for(const [prop,r] of Object.entries(head.gestureTemplates['tykho-wave-3'])){
           const [name,field]=prop.split('.');
           if(field==='rotation')head.armature.getObjectByName(name)?.rotation.set(r.x,r.y,r.z);
         }
         head.scene.updateMatrixWorld(true);
         const eye=position('LeftEye').lerp(position('RightEye'),.5);
         c.position.copy(base.p);c.lookAt(base.t);
         if(frame==='three-quarter'){
           const focus=eye.clone();focus.y-=.088;const up=new Vector3(0,1,0),yaw=Math.PI*35/180;
           c.position.sub(focus).applyAxisAngle(up,yaw).add(focus);
           c.lookAt(base.t.clone().sub(focus).applyAxisAngle(up,yaw).add(focus));
         }
         c.updateMatrixWorld(true);
         const right=new Vector3().setFromMatrixColumn(c.matrixWorld,0), back=new Vector3().setFromMatrixColumn(c.matrixWorld,2);
         const points=frame==='wave'?[eye.clone().addScaledVector(right,-.103),eye.clone().addScaledVector(right,.103),...['RightHand','RightHandThumb3','RightHandIndex4','RightHandMiddle4','RightHandRing4','RightHandPinky4'].map(position).filter(Boolean)]:[eye];
         let lo,hi;
         for(let i=0;i<6;i++){
           const xs=points.map(p=>p.clone().project(c).x);lo=Math.min(...xs);hi=Math.max(...xs);
           if(hi-lo<1.63)break;
           c.position.addScaledVector(back,.075);c.updateMatrixWorld(true);
         }
         c.position.addScaledVector(right,(lo+hi)*.5*(-c.worldToLocal(eye.clone()).z)*Math.tan(c.fov*Math.PI/360)*c.aspect);c.updateMatrixWorld(true);
         head.renderer.setPixelRatio(3);
         fxaa.draw(()=>head.renderer.render(head.scene,c),head.scene);
         const hand=position('RightHandMiddle2')?.project(c).toArray();
         return {used:[...used],hand,canvas:[head.renderer.domElement.width,head.renderer.domElement.height]};
       }
     };
   `)});
 });
 await page.goto(url+(variant==='rb'?'?avatar=rb':''));
 await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
 await page.getByRole('button',{name:label,exact:true}).tap();
 const surface=page.locator('[data-call-scene="true"][data-avatar-ready="true"]');
 const canvas=surface.locator('canvas');
 await expect(canvas).toBeVisible({timeout:45000});
 await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:45000}).toBe(true);
 await expect.poll(()=>page.evaluate(()=>window.__rbReview.resting()),{timeout:28000}).toBe(true);
 await surface.locator('img.talking-head-room').evaluate(el=>el.decode());
 assert.equal(errs.length,0,errs.join('\n'));
 assert(urls.some(([p,s])=>p.endsWith('/'+cast+(variant==='rb'?'-rb':'')+'.glb')&&s===200),JSON.stringify(urls));
 const result={urls,frames:{}};
 for(const pose of poses){
   const data=await page.evaluate(p=>window.__rbReview.draw(p),pose);
   assert.deepEqual(data.canvas,[1170,2532]);
   const key={smile:'mouthSmileLeft',a:'viseme_aa',o:'viseme_O',m:'viseme_PP'}[pose];
   if(key)assert(data.used.includes(key));
   if(pose==='wave')assert(data.hand.slice(0,2).every(v=>Math.abs(v)<1));
   const img=await page.screenshot({scale:'device',animations:'disabled',timeout:45000});
   const {width,height}=await sharp(img).webp({quality:79}).toFile(`status/review/rocketbox/${cast}-${variant}-${pose}.webp`);
   assert.deepEqual([width,height],[1170,2532]);result.frames[pose]=data;
 }
 await page.close();
 console.log(cast,variant,'OK');
 return result;
}
try{
 const scenes={};
 for(const [cast,label] of [['mira','Міра'],['marko','Марко']]){
   const [a,b]=await Promise.all([shoot(cast,label,'current'),shoot(cast,label,'rb')]);
   scenes[cast+'-current']=a;scenes[cast+'-rb']=b;
 }
 await writeFile('status/review/rocketbox/capture-audit.json',JSON.stringify({browser:'Chromium, iPhone viewport emulation',viewport:[390,844],dpr:3,scenes},null,2)+'\n');
} finally {await browser.close();}
