import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';

const profiles=process.env.CALL_DEVICE?[process.env.CALL_DEVICE]:['iPhone 13','iPhone SE'];
const site=process.env.CALL_URL||'http://127.0.0.1:4175/ai-companion-game/';
const url=new URL(site);url.searchParams.set('incoming-call','1');
const output=process.env.CALL_SCREENSHOTS;
const verifyMouth=process.env.CALL_VERIFY_MOUTH!=='0';
if(output)await mkdir(output,{recursive:true});
const server=process.env.CALL_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4175',REVIEW_DIST:process.env.CALL_DIST||'dist-call'},stdio:'inherit',
});
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(site).then(r=>r.ok,()=>false))break;
   if(i>=40||server.exitCode!==null)throw Error('Call review preview unavailable');
   await delay(150);
 }
 browser=await webkit.launch();
 for(const profile of profiles){
   const capture=Boolean(output)&&profile==='iPhone 13';
   const page=await browser.newPage({...devices[profile],locale:'uk-UA',...(capture?{viewport:{width:390,height:844},deviceScaleFactor:1}:{}),serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
   await page.addInitScript(()=>{
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({name:'Міра',gender:'female',hair:'bob',outfit:'home'}));
     localStorage.setItem('tykho:tutorialSeen','true');
     const state=window.callTest={submitted:0,started:0,ended:0,lang:null,camera:[],tracksStopped:0,frames:0,recognizer:null};
     Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class {constructor(text){this.text=text}}});
     let job,spoken;
     Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
       resume(){},getVoices(){return [{lang:'uk-UA'}]},
       cancel(){clearTimeout(job);if(spoken?.volume!==0&&spoken)state.ended++;spoken=null},
       speak(utterance){spoken=utterance;if(utterance.volume===0)return;
         setTimeout(()=>{if(spoken!==utterance)return;state.started=performance.now();state.lang=utterance.lang;utterance.onstart?.()},16);
         job=setTimeout(()=>{if(spoken!==utterance)return;utterance.onend?.();spoken=null},5500);
       },
     }});
     Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class {
       start(){state.recognizer=this;setTimeout(()=>this.onstart?.(),0)}
       abort(){this.onend?.()}
     }});
     Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(constraints){
       state.camera.push(constraints);const stream=new MediaStream();
       Object.defineProperty(stream,'getTracks',{value:()=>[{stop(){state.tracksStopped++}}]});
       return stream;
     }}});
     document.addEventListener('submit',event=>{if(event.target.matches('.video-call-form'))state.submitted=performance.now()},true);
     const fb=new WeakMap();
     for(const kind of ['WebGLRenderingContext','WebGL2RenderingContext']){
       const proto=window[kind]?.prototype;if(!proto)continue;
       const bind=proto.bindFramebuffer;
       proto.bindFramebuffer=function(target,value){if(target===this.FRAMEBUFFER||target===this.DRAW_FRAMEBUFFER)fb.set(this,value);return bind.call(this,target,value)};
       for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
         const draw=proto[name];if(!draw)continue;
         proto[name]=function(...args){if(state.canvas===this.canvas&&!fb.get(this))state.drawn=true;return draw.apply(this,args)};
       }
     }
   });
   const b=name=>page.getByRole('button',{name,exact:true});
   const shot=async label=>{if(capture)await page.screenshot({path:`${output}/${label}.jpg`,scale:'css',type:'jpeg',quality:90})};
   await page.goto(url.href);
   await expect(page.getByRole('heading',{name:'Міра дзвонить…'})).toBeVisible({timeout:30000});
   await shot('01-incoming');
   await b('Прийняти').tap();
   await expect(page.locator('main[data-call-screen=active]')).toBeVisible();
   await expect(b('Увімкнути камеру')).toHaveAttribute('aria-pressed','false');
   await expect(b('Увімкнути мікрофон')).toHaveAttribute('aria-pressed','false');
   expect(await page.evaluate(()=>callTest.camera.length)).toBe(0);
   const canvas=page.locator('.companion-canvas[data-call-scene=true][data-scene-ready=true] canvas');
   await expect(canvas).toBeVisible({timeout:45000});
   await b('Увімкнути мікрофон').tap();
   await expect(page.locator('main')).toHaveAttribute('data-call-phase','listening');
   expect(await page.evaluate(()=>[callTest.recognizer.lang,callTest.recognizer.continuous])).toEqual(['uk-UA',true]);
   await shot('02-listening');
   const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
   await field.fill('Привіт! Мене звати Олена.');
   await b('Надіслати повідомлення').tap();
   await expect(page.locator('.video-call-caption')).toContainText('Олена');
   await expect(page.locator('main')).toHaveAttribute('data-call-phase','speaking',{timeout:2000});
   if(verifyMouth)await page.waitForFunction(()=>{const probe=document.querySelector('.companion-canvas[data-call-scene=true] canvas')?.__callMouthProbe;return probe&&probe.source!=='idle'&&probe.open>.04},{},{timeout:2000});
   const latency=await page.evaluate(()=>({ms:Math.round(callTest.started-callTest.submitted),lang:callTest.lang}));
   expect(latency.lang).toBe('uk-UA');
   expect(latency.ms).toBeGreaterThanOrEqual(0);
   expect(latency.ms).toBeLessThanOrEqual(2000);
   await shot('03-speaking');
   await page.evaluate(()=>callTest.recognizer.onspeechstart());
   await expect(page.locator('main')).toHaveAttribute('data-call-phase','listening');
   expect(await page.evaluate(()=>callTest.ended)).toBeGreaterThan(0);
   await page.evaluate(()=>{
     const result=[{transcript:'Ти пам’ятаєш моє ім’я?'}];result.isFinal=true;
     callTest.utteranceEnd=performance.now();
     callTest.recognizer.onresult({resultIndex:0,results:[result]});
   });
   await expect(page.locator('.video-call-caption')).toContainText('Олена');
   await expect(page.locator('main')).toHaveAttribute('data-call-phase','speaking',{timeout:2000});
   const spokenMs=await page.evaluate(()=>Math.round(callTest.started-callTest.utteranceEnd));
   expect(spokenMs).toBeGreaterThanOrEqual(0);
   expect(spokenMs).toBeLessThanOrEqual(2000);
   await b('Увімкнути камеру').tap();
   await expect(page.locator('.video-call-self video')).toBeVisible();
   expect(await page.evaluate(()=>callTest.camera[0].audio)).toBe(false);
   const performanceSample=await canvas.evaluate(async el=>{
     await new Promise(resolve=>setTimeout(resolve,2000));
     const state=window.callTest;state.canvas=el;const start=performance.now();
     const frames=await new Promise(resolve=>{
       let count=0,ticks=0;
       const backingWidths=new Set([el.width]);
       function frame(time){
         ticks++;backingWidths.add(el.width);
         if(state.drawn){count++;state.drawn=false}
         if(time-start>=5500)resolve({count,ticks,elapsed:time-start,backingWidths:[...backingWidths]});
         else requestAnimationFrame(frame);
       }
       requestAnimationFrame(frame);
     });
     state.canvas=null;
     return {fps:+(1000*frames.count/frames.elapsed).toFixed(2),
       rafFps:+(1000*frames.ticks/frames.elapsed).toFixed(2),
       floatTargets:el.getContext('webgl2')?.getSupportedExtensions()?.includes('EXT_color_buffer_float'),
       dpr:frames.backingWidths.map(width=>+(width/el.clientWidth).toFixed(2))};
   });
   const {fps}=performanceSample;
   console.log(JSON.stringify({profile,...performanceSample}));
   expect(fps,`${profile} sustained visible call draws per second`).toBeGreaterThanOrEqual(30);
   await b('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
   expect(await page.evaluate(()=>callTest.tracksStopped)).toBe(1);
   await shot('04-ended');
   expect(errors).toEqual([]);
   await b('Повернутися додому').tap();
   await expect(b('Подзвонити Мірі')).toBeVisible();
   console.log(JSON.stringify({profile,fps,responseMs:latency.ms,spokenResponseMs:spokenMs,noErrors:true,lipMovement:verifyMouth}));
   await page.close();
 }
}finally{await browser?.close();server?.kill()}
