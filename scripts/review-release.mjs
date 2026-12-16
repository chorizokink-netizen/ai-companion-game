import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,expect,webkit} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4189/ai-companion-game/';
const out=process.env.REVIEW_OUT||'status/review/release-1';
const engine=process.env.REVIEW_ENGINE||'webkit';
const browser=await (engine==='chromium'?chromium:webkit).launch(engine==='chromium'?{
 executablePath:process.env.CHROMIUM_BIN||undefined,
 args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
}:{});
const data=[];
try{
 await mkdir(out,{recursive:true});
 for(const [gender,cast,name] of [['female','mira','Міра'],['male','marko','Марко']]){
   const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL/i.test(m.text()))errors.push(m.text())});
   await page.goto(url);
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name,exact:true}).tap();
   const surface=page.getByRole('button',{name:'Керування дзвінком',exact:true});
   const canvas=page.locator('[data-avatar-ready=true] canvas');
   const save=async tag=>{
     const details=await canvas.evaluate(el=>({deviceDpr:devicePixelRatio,actualDpr:el.getContext('webgl2').drawingBufferWidth/el.clientWidth,metrics:el.__callRenderMetrics}));
     assert.equal(details.deviceDpr,3);
     assert.ok(details.actualDpr>=1&&details.actualDpr<=2.01);
     const file=cast+'-'+tag+'.jpg';
     const shot=await page.screenshot({path:out+'/'+file,type:'jpeg',quality:92,scale:'css'});
     const {width,height}=await sharp(shot).metadata();assert.deepEqual([width,height],[390,844]);
     data.push({file,gender,...details});
   };
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:wave-hand-visible').length>0,undefined,{timeout:15000});
   await save('wave');
   await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:15000}).toBe(true);
   await expect.poll(()=>canvas.evaluate(el=>el.__callBlink)).toBeLessThan(.10);
   await save('front');
   await surface.evaluate(el=>{
     el.setPointerCapture=()=>{};
     const emit=(type,id,x)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:id,clientX:x,clientY:180}));
     emit('pointerdown',1,130);emit('pointerdown',2,188);
     emit('pointermove',1,94);emit('pointermove',2,225);
     emit('pointerup',2,225);emit('pointerup',1,94);
   });
   await expect.poll(()=>canvas.evaluate(el=>el.__callOrbit?.zoom)).toBeLessThan(.781);
   await save('close');
   if(cast==='mira'){
     const diag=page.locator('[data-call-diagnostics]');
     await expect(diag).toHaveCount(0);
     for(let i=0;i<3;i++)await page.touchscreen.tap(22,28);
     await expect(diag).toHaveText(/FPS [0-9.]+ · DPR [0-9.]+ · CPU [0-9.]+ ms\/frame/);
     await save('diagnostics');
     for(let i=0;i<3;i++)await page.touchscreen.tap(22,28);
     await expect(diag).toHaveCount(0);
     await expect(page.locator('#clean-call-controls')).toHaveCount(0);
   }
   assert.deepEqual(errors,[]);
   await page.close();
 }
 await writeFile(out+'/results.json',JSON.stringify({engine,viewport:[390,844],deviceDpr:3,hardwareIPhone:false,captures:data},null,2)+'\n');
 console.log(JSON.stringify(data));
}finally{await browser.close()}
