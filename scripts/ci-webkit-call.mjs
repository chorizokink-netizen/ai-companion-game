import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,devices,expect,webkit} from '@playwright/test';
import {stubLocalPiper} from './stub-local-piper.mjs';
import {MARKO_ENABLED} from '../shared/companions.mjs';

const profiles=process.env.CALL_DEVICE?[process.env.CALL_DEVICE]:['iPhone 13','iPhone SE'];
const avatars=process.env.CALL_AVATAR?[process.env.CALL_AVATAR]:MARKO_ENABLED?['Міра','Марко']:['Міра'];
if(!MARKO_ENABLED&&avatars.includes('Марко'))throw Error('Marko is disabled for this release');
const site=process.env.CALL_URL||'http://127.0.0.1:4175/ai-companion-game/';
const artifacts=process.env.CALL_ARTIFACTS||'artifacts';
const screenshots=process.env.CALL_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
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
   browserEnv.LP_NUM_THREADS=String(Math.min(4,Math.max(1,availableParallelism())));
 }
 browser=await (process.env.CALL_ENGINE==='chromium'?chromium:webkit).launch({env:browserEnv});
 for(const profile of profiles)for(const avatar of avatars){
   const page=await browser.newPage({...devices[profile],...(screenshots?{viewport:{width:390,height:844}}:{}),locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
   // This fixture verifies the ordinary greeting and wave, independent of CI run time.
   await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
   const errors=[],turns=[],audioStarts=[];
   // Keep the full SE server microphone and memory route when Mira is the only cast.
   const remember=profile==='iPhone SE'&&avatar===(MARKO_ENABLED?'Марко':'Міра');
   const serverMic=process.env.CALL_SERVER_MIC==='1'||remember;
   let clips=0,endedCalls=0;
   let returning=false;
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
   // This suite exercises the legacy fallback and the server WAV path;
   // ci-webkit-local-piper.mjs uses the real local models and WASM.
   await stubLocalPiper(page,site);
   await page.route(endpoint+'/**',async route=>{
     const request=route.request(),path=new URL(request.url()).pathname;
     const headers={'access-control-allow-origin':new URL(site).origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'Content-Type, Authorization, X-Memory-Key'};
     if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
     if(path==='/api/call/warm'){expect(request.method()).toBe('POST');return route.fulfill({status:202,headers,json:{ok:true}})}
     if(path==='/api/health')return route.fulfill({status:200,headers,json:{ok:true,mode:returning?'demo':'live',speechFallback:serverMic}});
     if(path==='/api/call/transcribe'){
       expect(serverMic).toBe(true);
       expect(request.headers()['content-type']).toBe('audio/wav');
       const wave=request.postDataBuffer();
       expect(wave.toString('ascii',0,4)).toBe('RIFF');
       expect(wave.readUInt16LE(22)).toBe(1);
       expect(wave.readUInt32LE(24)).toBe(16000);
       clips++;
       return route.fulfill({status:200,headers,json:{transcript:'Розповім тобі історію.'}});
     }
     if(path==='/api/call/end'){
       expect(remember).toBe(true);
       expect(request.headers()['x-memory-key']).toMatch(/^[a-f0-9]{64}$/u);
       expect(request.postDataJSON().callId).toBe(turns[0].callId);
       endedCalls++;
       return route.fulfill({status:200,headers,json:{remembered:1}});
     }
     expect(path).toBe('/api/call/turn');
     const body=request.postDataJSON();
     expect(body.adultConfirmed).toBe(true);
     expect(body.callId).toMatch(/^[a-f0-9]{32}$/);
     if(remember)expect(request.headers()['x-memory-key']).toMatch(/^[a-f0-9]{64}$/u);
     else expect(request.headers()['x-memory-key']).toBeUndefined();
     const callIndex=turns.filter(turn=>turn.callId===body.callId).length;
     turns.push(body);
     const payload=[{type:'start',version:1,language:'uk',crisis:false},
       {type:'sentence',seq:0,text:replyText[callIndex],mood:callIndex===1?'surprised':'neutral',...(callIndex===1?{gesture:'nod'}:{})},
       {type:'audio',seq:0,engine:'fixture',audio:{mimeType:'audio/wav',base64:wav64},talkingHead:{visemes:['viseme_aa', 'viseme_PP', 'viseme_sil'],vtimes:[0, 980, 2550],vdurations:[980, 1570, 450]}},
       {type:'done',sentences:1,mode:returning?'local':'live'}].map(value=>JSON.stringify(value)).join('\n')+'\n';
     return route.fulfill({status:200,headers,contentType:'application/x-ndjson',body:payload});
   });
   await page.exposeFunction('recordCallStart',()=>audioStarts.push(Date.now()));
   await page.addInitScript(({serverMic})=>{
     const state=window.callTest={camera:[],tracksStopped:0,recognizer:null,localSpoken:[],mouthFrames:[]};
     function recordMouth(){
       const probe=document.querySelector('[data-call-scene=true] canvas')?.__callMouthProbe;
       if(probe?.source==='viseme'||probe?.cue)state.mouthFrames.push({viseme:probe.viseme,open:probe.open,cue:probe.cue});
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
     const Recognition=class {
       start(){state.recognizer=this;setTimeout(()=>this.onstart?.(),0)}
       abort(){this.onend?.()}
     };
     for(const name of ['webkitSpeechRecognition','SpeechRecognition'])
       Object.defineProperty(window,name,{configurable:true,value:serverMic?undefined:Recognition});
     if(serverMic){
       const NativeWorklet=window.AudioWorkletNode;
       window.AudioWorkletNode=class extends NativeWorklet{
         constructor(ctx,name,options){
           super(ctx,name,options);
           if(name!=='call-pcm')return;
           state.emitPCM=(loud,quiet)=>{
             const emit=(level)=>this.port.onmessage?.({data:new Float32Array(options.processorOptions.size).fill(level).buffer});
             for(let i=0;i<loud;i++)emit(.08);
             for(let i=0;i<quiet;i++)emit(0);
           };
         }
       };
     }
     const startAudio=window.AudioBufferSourceNode?.prototype?.start;
     if(startAudio)AudioBufferSourceNode.prototype.start=function(...args){
       void window.recordCallStart();
       return startAudio.apply(this,args);
     };
     Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(constraints){
       if(serverMic&&constraints.audio){
         const ctx=new AudioContext(), stream=ctx.createMediaStreamDestination().stream;
         const track=stream.getAudioTracks()[0], stop=track.stop.bind(track);
         track.stop=()=>{stop();void ctx.close()};
         return stream;
       }
       state.camera.push(constraints);const stream=new MediaStream();
       Object.defineProperty(stream,'getTracks',{value:()=>[{stop(){state.tracksStopped++}}]});
       stream.getVideoTracks=()=>[];
       return stream;
     }}});
   },{serverMic});
   const b=name=>page.getByRole('button',{name,exact:true});
   const active=page.locator('main[data-call-screen=active]');
   const caption=page.locator('.video-call-caption');
   const surface=b('Керування дзвінком');
   const menu=page.locator('#clean-call-controls');
   const showMenu=async()=>{if(!await menu.isVisible())await surface.tap()};
   const label=(profile==='iPhone SE'?'se':'13')+'-'+(avatar==='Марко'?'mark':'mira');
   const shot=async(name)=>{if(screenshots)await page.screenshot({path:screenshots+'/'+label+'-'+name+'.png',scale:'css'})};
   await page.goto(new URL("?video=0",site).href);
   await b('Мені є 18').tap();
   await expect(page.getByRole('heading',{name:'Обери співрозмовника'})).toBeVisible();
   await expect(b('Марко')).toHaveCount(MARKO_ENABLED?1:0);
   await page.evaluate(()=>document.addEventListener('click',()=>performance.mark('test:avatar-pick'),{once:true,capture:true}));
   await b(avatar).tap();
   await expect(active).toBeVisible({timeout:3000});
   await expect(active.locator('time, h1, .video-call-settings-button, .video-call-mode, .video-call-form')).toHaveCount(0);
   await expect(menu).toHaveCount(0);
   await expect(caption).toContainText('Привіт!');
   expect(await page.evaluate(()=>callTest.localSpoken.length)).toBe(0);
   await expect(active).toHaveAttribute('data-call-connection','unset');
   for(const name of ['Подзвонити Мірі','Прийняти','Дім','Разом','Кіт'])await expect(b(name)).toHaveCount(0);
   expect(await page.evaluate(()=>callTest.camera.length)).toBe(0);
   const canvas=page.locator('.companion-canvas[data-call-scene=true][data-scene-ready=true] canvas');
   await expect(canvas).toBeVisible({timeout:45000});

   await page.waitForFunction(()=>performance.getEntriesByName('tykho:greeting-smile-visible').length>0,undefined,{timeout:10000});
   await expect.poll(()=>page.evaluate(()=>callTest.mouthFrames.length)).toBeGreaterThan(0);
   if(screenshots)await page.waitForFunction(()=>document.querySelector('[data-call-scene] canvas')?.__callHeadFramed,undefined,{timeout:15000});
   await shot('clean');
   // A slow avatar load must not allow the earlier character tap to start speech.
   expect(await page.evaluate(()=>callTest.localSpoken.length)).toBe(0);
   await surface.tap();
   await expect(b('Увімкнути камеру')).toHaveAttribute('aria-pressed','false');
   await expect(b('Увімкнути мікрофон')).toHaveAttribute('aria-pressed','false');
   await expect.poll(()=>page.evaluate(()=>callTest.localSpoken.length)).toBeGreaterThan(0);
   await shot('menu');
   // The speech fixture reports the utterance before its asynchronous start mark.
   await page.waitForFunction(()=>performance.getEntriesByName('fixture:first-speech').length>0);
   const entered=await page.evaluate(()=>{
     const at=name=>performance.getEntriesByName(name)[0]?.startTime;
     const pick=at('test:avatar-pick');
     return {firstFrameMs:Math.round(at('tykho:avatar-first-frame')-pick),greetingSmileMs:Math.round(at('tykho:greeting-smile-visible')-pick),speechFixtureMs:Math.round(at('fixture:first-speech')-pick)};
   });
   expect(entered.firstFrameMs).toBeGreaterThan(0);
   expect(entered.greetingSmileMs).toBeGreaterThanOrEqual(entered.firstFrameMs);
   expect(await page.evaluate(()=>performance.getEntriesByName('tykho:wave-hand-visible').length)).toBe(0);
   expect(entered.speechFixtureMs).toBeGreaterThan(0);

   await expect(menu).toHaveCount(0,{timeout:6000});
   await surface.tap();
   await b('Завершити дзвінок').tap();
   await b('Налаштування').tap();
   const dialog=page.getByRole('dialog',{name:'Налаштування'});
   await expect(dialog).toBeVisible();
   await dialog.getByLabel('Адреса сервера').fill(endpoint);
   if(remember)await page.getByRole('checkbox',{name:'Запам’ятовувати на підключеному сервері'}).check();
   await b('Перевірити й зберегти').tap();
   await expect(dialog.getByRole('status')).toContainText('Сервер підключений');
   await b('Закрити').tap();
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
   await showMenu();
   await b('Написати повідомлення').tap();
   const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
   await field.fill('Мене звати Олена.');
   await b('Надіслати повідомлення').tap();
   await expect(caption).toContainText(replyText[1]);
   await expect(page.locator('[data-head-mood]')).toHaveAttribute('data-head-mood','surprised');
   await expect.poll(()=>audioStarts.length).toBeGreaterThanOrEqual(2);
   await expect.poll(()=>page.evaluate(()=>callTest.mouthFrames.some(frame=>frame.viseme==='aa'&&frame.open>.035))).toBe(true);
   await expect.poll(()=>page.evaluate(()=>callTest.mouthFrames.some(frame=>frame.viseme==='PP'&&frame.open>.035))).toBe(true).catch(async error=>{
     const heard=await page.evaluate(()=>({cues:[...new Set(callTest.mouthFrames.map(f=>f.viseme+':'+(f.cue?.from??'—')+'/'+(f.cue?.to??'—')))],clock:document.querySelector('.talking-head-canvas')?.__callAudioClock}));
     throw new Error('Expected native /m p b/ closure; rendered '+JSON.stringify(heard),{cause:error});
   });
   await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:5000});
   await showMenu();
   await b('Увімкнути мікрофон').tap();
   await page.getByRole('button',{name:'Дозволити мікрофон',exact:true}).tap();
   await expect(active).toHaveAttribute('data-call-phase','listening');
   if(serverMic){
     expect(clips).toBe(0);
     await page.waitForFunction(()=>typeof callTest.emitPCM==='function');
     await page.evaluate(()=>callTest.emitPCM(4,30));
     await expect.poll(()=>clips).toBe(1);
   }else await page.evaluate(()=>{
     const r=[{transcript:'Розповім тобі історію.'}];r.isFinal=true;
     callTest.recognizer.onresult({resultIndex:0,results:[r]});
   });
   await expect(caption).toContainText(replyText[2]);
   await expect.poll(()=>audioStarts.length).toBeGreaterThanOrEqual(3);
   expect(new Set(turns.map(body=>body.callId)).size).toBe(1);
   expect(turns[2].history).toHaveLength(2);
   const localSpoken=await page.evaluate(()=>callTest.localSpoken);
   expect(localSpoken).toHaveLength(2); // Local opening and its farewell; the laptop voiced the next three lines.
   expect(localSpoken[1]).toMatch(/бережи себе|тепло з тобою поговорити/u);
   await expect(active).toHaveAttribute('data-call-phase','speaking');
   await page.evaluate(serverMic=>serverMic?callTest.emitPCM(2,0):callTest.recognizer.onspeechstart(),serverMic);
   await expect(active).toHaveAttribute('data-call-phase','listening',{timeout:2200});
   await expect(menu).toHaveCount(0,{timeout:6000});
   await surface.evaluate(el=>{
     // Pointer events are injected in WebKit; the menu is opened with trusted touch taps.
     el.setPointerCapture=()=>{};
   });
   const drag=async (from,to)=>surface.evaluate(async(el,{from,to})=>{
     const emit=(type,x)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:1,clientX:x,clientY:180}));
     emit('pointerdown',from);
     for(let i=1;i<=12;i++){await new Promise(r=>requestAnimationFrame(r));emit('pointermove',from+(to-from)*i/12)}
     emit('pointerup',to);
   },{from,to});
   const readOrbit=()=>canvas.evaluate(el=>el.__callOrbit);
   await drag(36,290);
   await expect.poll(async()=>(await readOrbit()).yaw).toBeLessThan(-48);
   await expect(menu).toHaveCount(0);
   await shot('left');
   await drag(300,42);await drag(300,42);
   await expect.poll(async()=>(await readOrbit()).yaw).toBeGreaterThan(48);
   await expect(menu).toHaveCount(0);
   await shot('right');
   if(screenshots){
     await page.touchscreen.tap(155,190);await page.touchscreen.tap(155,190);
     await expect.poll(async()=>(await readOrbit()).yaw).toBeCloseTo(0,0);
   }
   await surface.evaluate(async(el)=>{
     const emit=(type,id,x)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:id,clientX:x,clientY:185}));
     emit('pointerdown',1,130);emit('pointerdown',2,185);
     emit('pointermove',1,90);emit('pointermove',2,225);
     emit('pointerup',2,225);emit('pointerup',1,90);
   });
   await expect.poll(async()=>(await readOrbit()).zoom).toBeLessThan(.82);
   await expect(menu).toHaveCount(0);
   await shot('zoom');
   // Use two touch taps at a fixed point, with no delay defaults.
   await page.touchscreen.tap(155,190);await page.touchscreen.tap(155,190);
   await expect.poll(async()=>(await readOrbit()).yaw).toBeCloseTo(0,0);
   await expect.poll(async()=>(await readOrbit()).zoom).toBeCloseTo(1,1);
   await expect(menu).toHaveCount(0);
   if(screenshots){await page.close();continue}
   const aa=await canvas.evaluate(el=>({
     msaa:el.getContext('webgl2').getContextAttributes().antialias,
     fxaa:el.__callFXAA,bands:el.__portraitBands,width:el.clientWidth,
   }));
   expect(aa.msaa).toBe(false);
   expect(aa.fxaa).toEqual(aa.bands.upper);
   expect(aa.bands.lower[0]).toBe(aa.width);
   expect(aa.fxaa[0]/aa.width).toBeGreaterThanOrEqual(1);
   const sample=await canvas.evaluate(async el=>{
     const surface=document.querySelector('.video-call-surface');
     const emit=(type,x)=>surface.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:3,clientX:x,clientY:180}));
     emit('pointerdown',160);
     const start=performance.now(), first=el.__callRenderedFrames;
     const frames=await new Promise(resolve=>{
       let ticks=0;
       const widths=new Set([el.width]);
       function frame(time){
         ticks++;widths.add(el.width);
         emit('pointermove',160+115*Math.sin((time-start)/270));
         if(time-start>=6000){emit('pointercancel',160);resolve({count:el.__callRenderedFrames-first,ticks,elapsed:time-start,widths:[...widths]})}
         else requestAnimationFrame(frame);
       }
       requestAnimationFrame(frame);
     });
     return {fps:+(1000*frames.count/frames.elapsed).toFixed(2),rafFps:+(1000*frames.ticks/frames.elapsed).toFixed(2),
       dpr:frames.widths.map(width=>+(width/el.clientWidth).toFixed(2))};
   });
   await expect(menu).toHaveCount(0);
   await writeFile(artifacts+'/fps-iphone-'+label+'.json',JSON.stringify({profile,avatar,...sample,physicalIPhoneVerified:false},null,2)+'\n');
   console.log(JSON.stringify({profile,avatar,...sample,streamedTurns:turns.length,noErrors:!errors.length}));
   expect(Math.min(...sample.dpr)).toBeGreaterThanOrEqual(1);
   expect(Math.max(...sample.dpr)).toBeLessThanOrEqual(2.01); // fractional CSS rounding
   // The hosted software renderer is not an iPhone GPU. Guard actual draw
   // liveness here and retain the uncapped numbers for hardware comparison.
   expect(sample.fps,profile+' '+avatar+' visible call draws per second').toBeGreaterThanOrEqual(15);
   const diag=page.locator('[data-call-diagnostics]');
   await expect(diag).toHaveCount(0);
   for(let i=0;i<3;i++)await page.touchscreen.tap(22,28);
   await expect(diag).toHaveText(/FPS [0-9.]+ · DPR [0-9.]+ · CPU [0-9.]+ ms\/frame/);
   for(let i=0;i<3;i++)await page.touchscreen.tap(22,28);
   await expect(diag).toHaveCount(0);
   await expect(menu).toHaveCount(0);
   await showMenu();
   await b('Увімкнути камеру').tap();
   await expect(page.locator('.video-call-self video')).toBeVisible();
   expect(await page.evaluate(()=>callTest.camera[0].audio)).toBe(false);
   await b('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
   await expect(b('Подзвонити знову')).toBeVisible();
   expect(await page.evaluate(()=>callTest.tracksStopped)).toBe(1);
   expect(errors).toEqual([]);
   returning=true;
   if(remember)await expect.poll(()=>endedCalls).toBe(1);
   await page.reload();
   await expect(active).toBeVisible({timeout:3000});
   await expect(caption).toContainText(replyText[0]);
   await expect(active).toHaveAttribute('data-call-connection','server-demo');
   await expect(page.getByRole('heading',{name:'Обери співрозмовника'})).toHaveCount(0);
   await expect(b('Подзвонити знову')).toHaveCount(0);
   await expect(canvas).toBeVisible({timeout:20000});
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:greeting-smile-visible').length>0,undefined,{timeout:10000});
   const returnSmileMs=await page.evaluate(()=>Math.round(performance.getEntriesByName('tykho:greeting-smile-visible')[0].startTime));
   console.log(JSON.stringify({profile,avatar,...entered,returnSmileMs,audio:'HTTPS WAV fixture; local speech stub',recognition:serverMic?'WAV fallback fixture':'WebKit SpeechRecognition fixture'}));
   await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:6000});
   await expect(active).toHaveAttribute('data-call-connection','server-demo');
   expect(turns).toHaveLength(4);
   expect(turns[3].callId).not.toBe(turns[0].callId);
   expect(errors).toEqual([]);
   await page.close();
 }
}finally{await browser?.close();server?.kill()}

// The full CI pass also exercises an actual offline call and idle clock.
if(!screenshots&&!process.env.CALL_DEVICE&&!process.env.CALL_AVATAR)await import('./ci-webkit-call-life.mjs');

// Keep model-backed audio in the established WebKit CI workflow. An external
// preview can run the dedicated probe itself with PIPER_URL.
if(!screenshots&&!process.env.CALL_DEVICE&&!process.env.CALL_AVATAR&&!process.env.CALL_URL)
  await import('./ci-webkit-local-piper.mjs');

// No-server turn timing and mic consent must work through the actual call UI.
if(!screenshots&&!process.env.CALL_DEVICE&&!process.env.CALL_AVATAR&&!process.env.CALL_URL){
  process.env.CALL_TURNS_OUT??='artifacts/call-turns';
  await import('./review-call-turns.mjs');
}

// Exercise the cached early clip on the real Web Audio/Piper path for all enabled casts.
if(!screenshots&&!process.env.CALL_DEVICE&&!process.env.CALL_AVATAR&&!process.env.CALL_URL){
  process.env.CALL_ACK_OUT??='artifacts/call-acknowledgments';
  await import('./review-call-acknowledgments.mjs');
}
