import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,devices,expect,webkit} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4189/ai-companion-game/';
const out=process.env.REVIEW_OUT||'status/review/sharp';
const engine=process.env.REVIEW_ENGINE==='chromium'?'chromium':'webkit';
const expectedAA=process.env.REVIEW_AA==='msaa'?'msaa':'fxaa';
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4189',REVIEW_DIST:process.env.REVIEW_DIST||'dist-call'},stdio:'inherit',
});
let browser;
const proof=[];
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>=50||server.exitCode!==null)throw Error('Call review preview unavailable');
   await delay(150);
 }
 browser=await (engine==='chromium'?chromium:webkit).launch(engine==='chromium'?{
   executablePath:process.env.CHROMIUM_BIN||undefined,
   args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
 }:{});
 await mkdir(out,{recursive:true});
 for(const [cast,name] of [['mira','Міра'],['marko','Марко']]){
   const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL/i.test(m.text()))errors.push(m.text())});
   await page.goto(url);
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name,exact:true}).tap();
   const surface=page.getByRole('button',{name:'Керування дзвінком',exact:true});
   const canvas=page.locator('[data-avatar-ready=true] canvas');
   await expect(canvas).toBeVisible({timeout:30000});
   await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:30000}).toBe(true);
   const state=()=>canvas.evaluate(el=>{
     const gl=el.getContext('webgl2');
     return {orbit:el.__callOrbit,dpr:window.devicePixelRatio,ratio:el.width/el.clientWidth,
       antialias:gl.getContextAttributes().antialias,fxaa:el.__callFXAA,backing:[el.width,el.height]};
   });
   const capture=async(tag)=>{
     await expect(page.locator('#clean-call-controls')).toHaveCount(0);
     await expect.poll(()=>canvas.evaluate(el=>el.__callBlink)).toBeLessThan(.08);
     const s=await state();
     assert.equal(s.dpr,3);
     assert.ok(s.ratio>=1.5,'Face backing pixel ratio is below 1.5');
     if(expectedAA==='fxaa'){
       assert.equal(s.antialias,false);
       assert.deepEqual(s.fxaa,s.backing);
     }else assert.equal(s.antialias,true);
     const file=cast+'-'+tag+'.png';
     const screenshot=await page.screenshot({path:out+'/'+file,scale:'css',timeout:30000});
     const {width,height}=await sharp(screenshot).metadata();
     assert.deepEqual([width,height],[390,844]);
     proof.push({file,...s});
     console.log(file,JSON.stringify(s));
   };
   await surface.evaluate(el=>{el.setPointerCapture=()=>{}});
   const drag=async(from,to)=>surface.evaluate((el,{from,to})=>{
     const e=(type,x)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:1,clientX:x,clientY:190}));
     e('pointerdown',from);e('pointermove',to);e('pointercancel',to);
   },{from,to});
   const yaw=()=>state().then(s=>s.orbit.yaw);
   await capture('front');
   await drag(88,232);
   await expect.poll(yaw).toBeLessThan(-40);
   await capture('left');
   await drag(338,50);
   await expect.poll(yaw).toBeGreaterThan(40);
   await capture('right');
   await surface.evaluate(el=>{
     for(let i=0;i<2;i++){
       for(const type of ['pointerdown','pointerup'])
         el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:4,clientX:155,clientY:190}));
     }
   });
   await expect.poll(yaw).toBeCloseTo(0,0);
   await surface.evaluate(el=>{
     const e=(type,id,x)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:id,clientX:x,clientY:185}));
     e('pointerdown',1,130);e('pointerdown',2,185);
     e('pointermove',1,90);e('pointermove',2,225);
     e('pointerup',2,225);e('pointerup',1,90);
   });
   await expect.poll(()=>state().then(s=>s.orbit.zoom)).toBeLessThan(.80);
   await capture('close');
   assert.deepEqual(errors,[]);
   await page.close();
 }
 await writeFile(out+'/results.json',JSON.stringify({engine,viewport:[390,844],physicalIPhoneVerified:false,aa:expectedAA,proof},null,2)+'\n');
}finally{await browser?.close();server?.kill()}
