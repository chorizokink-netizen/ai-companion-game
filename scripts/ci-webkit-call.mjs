import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';

const profiles=process.env.CALL_DEVICE?[process.env.CALL_DEVICE]:['iPhone 13','iPhone SE'];
const site=process.env.CALL_URL||'http://127.0.0.1:4175/ai-companion-game/';
const artifacts=process.env.CALL_ARTIFACTS||'artifacts';
await mkdir(artifacts,{recursive:true});
const server=process.env.CALL_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4175',REVIEW_DIST:process.env.CALL_DIST||'dist-call'},stdio:'inherit',
});
const frameCount=24000;
const wav=Buffer.alloc(44+frameCount*2);
wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
wav.write('data',36);wav.writeUInt32LE(frameCount*2,40);
for(let i=0;i<frameCount;i++)wav.writeInt16LE(Math.round(Math.sin(i/8000*440*2*Math.PI)*1800),44+i*2);
const wav64=wav.toString('base64');
const endpoint='https://call.example.test';
const replyText=['Привіт! Як пройшов твій день?','Приємно познайомитися, Олено!','Дякую, що поділилася цією історією.'];
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(site).then(r=>r.ok,()=>false))break;
   if(i>=50||server.exitCode!==null)throw Error('Call review preview unavailable');
   await delay(150);
 }
 const browserEnv={...process.env};
 if(browserEnv.LIBGL_ALWAYS_SOFTWARE==='1'){
   // Keep software raster workers from starving the WebKit compositor.
   browserEnv.LP_NUM_THREADS=String(Math.min(4,Math.max(1,Math.floor(availableParallelism()/2))));
 }
 browser=await webkit.launch({env:browserEnv});
 for(const profile of profiles){
   const page=await browser.newPage({...devices[profile],locale:'uk-UA',serviceWorkers:'block'});
   const errors=[],turns=[],audioStarts=[];
   let returning=false;
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
   await page.route(endpoint+'/**',async route=>{
     const request=route.request(),path=new URL(request.url()).pathname;
     const headers={'access-control-allow-origin':new URL(site).origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'Content-Type, Authorization'};
     if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
     if(path==='/api/health')return route.fulfill({status:200,headers,json:{ok:true,mode:returning?'demo':'live'}});
     expect(path).toBe('/api/call/turn');
     const body=request.postDataJSON();
     expect(body.adultConfirmed).toBe(true);
     expect(body.callId).toMatch(/^[a-f0-9]{32}$/);
     expect(request.headers()['x-memory-key']).toBeUndefined();
     const callIndex=turns.filter(turn=>turn.callId===body.callId).length;
     turns.push(body);
     const payload=[{type:'start',version:1,language:'uk',crisis:false},
       {type:'sentence',seq:0,text:replyText[callIndex]},
       {type:'audio',seq:0,engine:'fixture',audio:{mimeType:'audio/wav',base64:wav64},visemes:[{atMs:0,id:'A'},{atMs:980,id:'MBP'},{atMs:2550,id:'SIL'}]},
       {type:'done',sentences:1,mode:returning?'local':'live'}].map(value=>JSON.stringify(value)).join('\n')+'\n';
     return route.fulfill({status:200,headers,contentType:'application/x-ndjson',body:payload});
   });
   await page.exposeFunction('recordCallStart',()=>audioStarts.push(Date.now()));
   await page.addInitScript(()=>{
     const state=window.callTest={camera:[],tracksStopped:0,recognizer:null,localSpoken:[],mouthFrames:[]};
     function recordMouth(){
       const probe=document.querySelector('[data-call-scene=true] canvas')?.__callMouthProbe;
       if(probe?.source==='viseme')state.mouthFrames.push({viseme:probe.viseme,open:probe.open});
       requestAnimationFrame(recordMouth);
     }
     requestAnimationFrame(recordMouth);
     Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class {constructor(text){this.text=text}}});
     let job,spoken;
     Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
       resume(){},getVoices(){return [{lang:'uk-UA'}]},
       cancel(){clearTimeout(job);spoken=null},
       speak(utterance){spoken=utterance;if(utterance.volume===0)return;
         state.localSpoken.push(utterance.text);
         setTimeout(()=>{if(spoken===utterance){performance.mark('fixture:first-speech');utterance.onstart?.()}},16);
         job=setTimeout(()=>{if(spoken!==utterance)return;utterance.onend?.();spoken=null},650);
       },
     }});
     Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class {
       start(){state.recognizer=this;setTimeout(()=>this.onstart?.(),0)}
       abort(){this.onend?.()}
     }});
     const startAudio=window.AudioBufferSourceNode?.prototype?.start;
     if(startAudio)AudioBufferSourceNode.prototype.start=function(...args){
       void window.recordCallStart();
       return startAudio.apply(this,args);
     };
     Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(constraints){
       state.camera.push(constraints);const stream=new MediaStream();
       Object.defineProperty(stream,'getTracks',{value:()=>[{stop(){state.tracksStopped++}}]});
       stream.getVideoTracks=()=>[];
       return stream;
     }}});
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
   const active=page.locator('main[data-call-screen=active]');
   const caption=page.locator('.video-call-caption');
   await page.goto(site);
   await b('Мені є 18').tap();
   await expect(page.getByRole('heading',{name:'Обери співрозмовника'})).toBeVisible();
   await page.evaluate(()=>document.addEventListener('click',()=>performance.mark('test:avatar-pick'),{once:true,capture:true}));
   await b(profile==='iPhone SE'?'Марк':'Міра').tap();
   await expect(active).toBeVisible({timeout:3000});
   await expect(active.locator('time')).toHaveText('00:00');
   await expect(caption).toContainText('Привіт!');
   await expect.poll(()=>page.evaluate(()=>callTest.localSpoken.length)).toBeGreaterThan(0);
   await expect(active).toHaveAttribute('data-call-connection','unset');
   for(const name of ['Подзвонити Мірі','Прийняти','Дім','Разом','Кіт'])await expect(b(name)).toHaveCount(0);
   await expect(b('Увімкнути камеру')).toHaveAttribute('aria-pressed','false');
   await expect(b('Увімкнути мікрофон')).toHaveAttribute('aria-pressed','false');
   expect(await page.evaluate(()=>callTest.camera.length)).toBe(0);
   const canvas=page.locator('.companion-canvas[data-call-scene=true][data-scene-ready=true] canvas');
   await expect(canvas).toBeVisible({timeout:45000});

   await page.waitForFunction(()=>performance.getEntriesByName('tykho:wave-first-frame').length>0);
   const entered=await page.evaluate(()=>{
     const at=name=>performance.getEntriesByName(name)[0]?.startTime;
     const pick=at('test:avatar-pick');
     return {waveMs:Math.round(at('tykho:wave-first-frame')-pick),speechFixtureMs:Math.round(at('fixture:first-speech')-pick)};
   });
   expect(entered.waveMs).toBeGreaterThan(0);
   expect(entered.speechFixtureMs).toBeGreaterThan(0);

   await b('Налаштування').tap();
   const dialog=page.getByRole('dialog',{name:'Налаштування'});
   await expect(dialog).toBeVisible();
   await dialog.getByLabel('Адреса сервера').fill(endpoint);
   await b('Перевірити й зберегти').tap();
   await expect(dialog.getByRole('status')).toContainText('Сервер підключений');
   await b('Закрити').tap();
   await b('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
   await b('Подзвонити знову').tap();
   await expect(active).toBeVisible();
   await expect(caption).toContainText(replyText[0]);
   await expect(active).toHaveAttribute('data-call-connection','online');
   await expect.poll(()=>audioStarts.length).toBeGreaterThanOrEqual(1);
   await expect(canvas).toBeVisible({timeout:45000});
   await page.waitForFunction(()=>document.querySelector('[data-call-scene=true] canvas')?.__callMouthProbe?.rigReady,undefined,{timeout:20000});
   await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:5000});
   await page.evaluate(()=>{callTest.mouthFrames=[]});
   const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
   await field.fill('Мене звати Олена.');
   await b('Надіслати повідомлення').tap();
   await expect(caption).toContainText(replyText[1]);
   await expect.poll(()=>audioStarts.length).toBeGreaterThanOrEqual(2);
   await expect.poll(()=>page.evaluate(()=>callTest.mouthFrames.some(frame=>frame.viseme==='A'&&frame.open>.035))).toBe(true);
   await expect.poll(()=>page.evaluate(()=>callTest.mouthFrames.some(frame=>frame.viseme==='MBP'))).toBe(true);
   await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:5000});
   await b('Увімкнути мікрофон').tap();
   await expect(active).toHaveAttribute('data-call-phase','listening');
   await page.evaluate(()=>{
     const r=[{transcript:'Розповім тобі історію.'}];r.isFinal=true;
     callTest.recognizer.onresult({resultIndex:0,results:[r]});
   });
   await expect(caption).toContainText(replyText[2]);
   await expect.poll(()=>audioStarts.length).toBeGreaterThanOrEqual(3);
   expect(new Set(turns.map(body=>body.callId)).size).toBe(1);
   expect(turns[2].history).toHaveLength(2);
   expect(await page.evaluate(()=>callTest.localSpoken.length)).toBe(1);
   await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:6000});
   const sample=await canvas.evaluate(async el=>{
     await new Promise(resolve=>setTimeout(resolve,2000));
     const state=window.callTest;state.canvas=el;const start=performance.now();
     const frames=await new Promise(resolve=>{
       let count=0,ticks=0;
       const widths=new Set([el.width]);
       function frame(time){
         ticks++;widths.add(el.width);
         if(state.drawn){count++;state.drawn=false}
         if(time-start>=6000)resolve({count,ticks,elapsed:time-start,widths:[...widths]});
         else requestAnimationFrame(frame);
       }
       requestAnimationFrame(frame);
     });
     state.canvas=null;
     return {fps:+(1000*frames.count/frames.elapsed).toFixed(2),rafFps:+(1000*frames.ticks/frames.elapsed).toFixed(2),
       dpr:frames.widths.map(width=>+(width/el.clientWidth).toFixed(2))};
   });
   const label=profile==='iPhone SE'?'se':'13';
   await writeFile(artifacts+'/fps-iphone-'+label+'.json',JSON.stringify({profile,...sample,physicalIPhoneVerified:false},null,2)+'\n');
   console.log(JSON.stringify({profile,...sample,streamedTurns:turns.length,noErrors:!errors.length}));
   expect(sample.fps,profile+' visible call draws per second').toBeGreaterThanOrEqual(30);
   await b('Увімкнути камеру').tap();
   await expect(page.locator('.video-call-self video')).toBeVisible();
   expect(await page.evaluate(()=>callTest.camera[0].audio)).toBe(false);
   await b('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
   await expect(b('Подзвонити знову')).toBeVisible();
   expect(await page.evaluate(()=>callTest.tracksStopped)).toBe(1);
   expect(errors).toEqual([]);
   returning=true;
   await page.reload();
   await expect(active).toBeVisible({timeout:3000});
   await expect(caption).toContainText(replyText[0]);
   await expect(active).toHaveAttribute('data-call-connection','server-demo');
   await expect(page.getByRole('heading',{name:'Обери співрозмовника'})).toHaveCount(0);
   await expect(b('Подзвонити знову')).toHaveCount(0);
   await expect(canvas).toBeVisible({timeout:20000});
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:wave-first-frame').length>0);
   const returnWaveMs=await page.evaluate(()=>Math.round(performance.getEntriesByName('tykho:wave-first-frame')[0].startTime));
   console.log(JSON.stringify({profile,...entered,returnWaveMs,audio:'HTTPS WAV fixture; local speech stub'}));
   await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:6000});
   await expect(active).toHaveAttribute('data-call-connection','server-demo');
   expect(turns).toHaveLength(4);
   expect(turns[3].callId).not.toBe(turns[0].callId);
   expect(errors).toEqual([]);
   await page.close();
 }
}finally{await browser?.close();server?.kill()}
