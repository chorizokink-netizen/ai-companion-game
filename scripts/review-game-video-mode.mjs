import {ACTIVE_HEROINE,knownPortraitIds} from '../shared/heroine-config.mjs';
import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir,readdir,writeFile} from 'node:fs/promises';
import {chromium,devices,webkit,expect} from '@playwright/test';
import sharp from 'sharp';
import {MARKO_ENABLED,SINGLE_MIRA_PORTRAIT,isDisabledCompanionAsset} from '../shared/companions.mjs';
import {recordVideoHandheld,reviewVideoHandheld} from './review-video-handheld.mjs';

const prefix='/ai-companion-game/';
const root=path.resolve(process.env.VIDEO_MODE_DIST??'dist');
const out=path.resolve(process.env.VIDEO_MODE_REVIEW??'status/review/video-mode-v2');
const live=!!process.env.VIDEO_MODE_URL;
const mediaPaths=live?[]:await readdir(path.join(root,'video-mode')).catch(()=>[]);
const grade=process.env.NEURAL_GRAPHICS_V1==='1'||mediaPaths.some(name=>/^media-mobile-720-[a-f0-9]{16}$/.test(name));
const compact=process.env.NEURAL_MOBILE_540==='1'||(grade&&process.env.NEURAL_MOBILE_540!=='0')||mediaPaths.some(name=>/^media-mobile-540-[a-f0-9]{16}$/.test(name));
const expectedPixels=device=>ACTIVE_HEROINE.mode==='validated-master'?(device==='iPhone SE'?[432,768]:[540,960]):compact&&(!grade||device==='iPhone SE')?[540,960]:[720,1280];
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.glb':'model/gltf-binary','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream','.webmanifest':'application/manifest+json'};
let blockPacks=false;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return}
 if(blockPacks&&(url.pathname.startsWith(prefix+'video-mode/media-r5/')||/^media-mobile-(432|540|720)-/.test(url.pathname.slice((prefix+'video-mode/').length)))&&url.pathname.endsWith('/manifest.json')){setTimeout(()=>res.writeHead(503).end(),350);return;}
 const name=url.pathname.slice(prefix.length)+(url.pathname.endsWith('/')?'index.html':'');
 try{const data=await readFile(path.join(root,name));res.writeHead(200,{'content-type':types[path.extname(name)]??'application/octet-stream'}).end(data);}
 catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(Number(process.env.VIDEO_MODE_LOCAL_PORT??0),'127.0.0.1',r));
const url=process.env.VIDEO_MODE_URL??'http://127.0.0.1:'+server.address().port+prefix;
const rtcTest=process.env.VIDEO_MODE_RTC_TEST==='1';
const browser=rtcTest||process.env.VIDEO_MODE_BROWSER==='chromium'
 ?await chromium.launch({executablePath:process.env.VIDEO_MODE_CHROMIUM??undefined,args:[
   '--no-sandbox',...(rtcTest?['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']:[]),
 ]})
 :await webkit.launch(process.env.VIDEO_MODE_WEBKIT_EXECUTABLE?{executablePath:process.env.VIDEO_MODE_WEBKIT_EXECUTABLE}:{});
const evidence={engine:browser.version(),physicalDevice:false,recognition:'browser API fixture, no real microphone',testedEntry:live?url:prefix,profiles:[]};
const sel={frame:'iframe[data-call-video-frame]',video:'button[data-call-video-option="video"]',three:'button[data-call-video-option="3d"]',face:id=>'select[data-call-video-face="'+id+'"]'};
async function shot(page,id){await sharp(await page.screenshot()).resize({width:585}).webp({quality:79}).toFile(path.join(out,id+'.webp'));}
function installedFrame(page){return page.frameLocator(sel.frame);}
async function settings(page){
 const gear=page.getByRole('button',{name:'Налаштування',exact:true});
 if(!await gear.isVisible())await page.getByRole('button',{name:'Керування дзвінком',exact:true}).tap();
 await gear.tap();
 await expect(page.locator('[data-call-video-options]')).toBeVisible({timeout:10000});
}
async function await3D(page){
 await expect(page.locator('main[data-call-screen="active"]')).toBeVisible({timeout:20000});
 await expect(page.locator(sel.frame)).toHaveCount(0);
}
async function configure(page,gender,face){
 await settings(page);await page.locator(sel.face(gender)).selectOption(face);
 if(await page.locator(sel.video).isVisible())await page.locator(sel.video).tap();
 await expect(page.locator(sel.frame)).toBeVisible({timeout:20000});
 await expect(installedFrame(page).locator('#call')).toHaveAttribute('data-screen','incoming',{timeout:15000});
}
async function type(frame,text){
 await frame.locator('#surface').tap();
 await frame.getByRole('button',{name:'Написати',exact:true}).tap();
 await frame.getByRole('textbox',{name:'Твоя репліка'}).fill(text);
 await frame.getByRole('button',{name:'Надіслати',exact:true}).tap();
}
async function profile(device,hour){
 const context=await browser.newContext({...devices[device],locale:'uk-UA'});
 await context.addInitScript(hour=>{
   Date.prototype.getHours=()=>hour;
   if(!location.pathname.includes('/video-mode/'))return;
   window.micFixture={starts:0,stops:0};
   const fake=class{
     start(){window.micFixture.starts++;window.testRecognizer=this;queueMicrotask(()=>this.onstart?.());}
     abort(){window.micFixture.stops++;}
   };
   Object.defineProperty(window,'SpeechRecognition',{value:fake});
   Object.defineProperty(window,'webkitSpeechRecognition',{value:fake});
 },hour);
 return context;
}

async function reviewSystemVoice(device,{stallReaction=false}={}){
 const context=await profile(device,12),page=await context.newPage(),voiceLoads=[];
 const endpoint=new URL(url).pathname;
 try{
  context.on('request',req=>{
   const pathname=new URL(req.url()).pathname;
   if(pathname.startsWith(endpoint)&&/voice\/.*\.(onnx|wasm)$/.test(pathname))voiceLoads.push(pathname);
  });
  await context.addInitScript(({stallReaction,portrait})=>{
   if(!location.pathname.endsWith('/video-mode/')){
    localStorage.setItem('tykho:age','true');
    localStorage.setItem('tykho:avatar',JSON.stringify({gender:'female'}));
    localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:portrait,male:'marko-1'}}));
    return;
   }
   window.mockSystemVoice={dispatches:[],submitted:null,workers:0,stallCount:0};
   if(stallReaction){
    const match=Cache.prototype.match;
    Cache.prototype.match=function(key,...args){
     const url=typeof key==='string'?key:key.url;
     if(/\/state-smile\.mp4$/.test(url)&&document.querySelector('#call')?.dataset.clip==='rich-mira-joy-01'){
      window.mockSystemVoice.stallCount++;return new Promise(()=>{});
     }
     return match.call(this,key,...args);
    };
   }
   const realWorker=window.Worker;
   window.Worker=class extends realWorker{
    constructor(url,...params){super(url,...params);if(new URL(url,location.href).pathname.includes('local-piper'))window.mockSystemVoice.workers++;}
   };
   addEventListener('submit',e=>{if(e.isTrusted&&e.target.id==='say')window.mockSystemVoice.submitted=performance.now();},true);
   class SystemFixture extends EventTarget{
    getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
    speak(voice){
     const {submitted,dispatches}=window.mockSystemVoice;
     if(submitted!==null&&voice.volume!==0){dispatches.push({elapsedMs:performance.now()-submitted,lang:voice.lang});window.mockSystemVoice.submitted=null;}
     setTimeout(()=>voice.onstart?.(),0);setTimeout(()=>voice.onend?.(),350);
    }
    cancel(){}
   }
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new SystemFixture()});
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
  },{stallReaction,portrait:SINGLE_MIRA_PORTRAIT??'mira-1'});
  await page.goto(new URL('?video=1',url).href);
  const frame=installedFrame(page),call=frame.locator('#call');
  await frame.getByRole('button',{name:'Відповісти'}).tap();
  await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
  if(compact){
   // The installed Ukrainian voice must not hide an exact recorded face
   // turn. The separate novel turns below still use that same native voice.
   await type(frame,'Нарешті вдалося!');
   await expect(call).toHaveAttribute('data-clip','rich-mira-joy-01',{timeout:5000});
   await expect(call).toHaveAttribute('data-speech-revision','v3');
   await expect(call).toHaveAttribute('data-reply','cached');
   await expect(call).toHaveAttribute('data-audio','idle',{timeout:13000});
   expect(await frame.locator('body').evaluate(()=>window.mockSystemVoice.dispatches)).toEqual([]);
   if(stallReaction){
    const count=await frame.locator('body').evaluate(()=>window.mockSystemVoice.stallCount);
    // Only Mira 1 has the optional signed Leonid reaction; Mira 2's native
    // silent clips must not be relabelled or loaded as that feature. Keep the
    // positive stall test when Mira 1 is enabled and assert no attempt for
    // Mira 2, plus return to listening and subsequent turns in both cases.
    if((SINGLE_MIRA_PORTRAIT??'mira-1')==='mira-1')expect(count).toBeGreaterThan(0);
    else{expect(count).toBe(0);await expect(call).not.toHaveAttribute('data-motion-source','leonid-v4');}
    await expect(call).toHaveAttribute('data-clip','listen',{timeout:5000});
   }
  }
  // Personalized replies remain uncached even when the ordinary food
  // and general intent responses now have exact V3 pairs.
  for(const [index,line] of ['Мене звати Лада.','Мене звати Олена.','Мене звати Софія.'].entries()){
   await type(frame,line);
   await expect.poll(()=>frame.locator('body').evaluate(()=>window.mockSystemVoice.dispatches.length),{timeout:2500}).toBe(index+1);
   await expect(call).toHaveAttribute('data-audio','idle',{timeout:6500});
  }
  if(compact){
   await expect(call).toHaveAttribute('data-video-resolution',expectedPixels(device).join('x'));
   await expect(call.locator('video')).toHaveCount(1);
  }
  const receipt=await frame.locator('body').evaluate(()=>window.mockSystemVoice);
  expect(receipt.workers).toBe(0);
  expect(voiceLoads).toEqual([]);
  expect(receipt.dispatches.every(x=>x.lang==='uk-UA'&&x.elapsedMs>=0&&x.elapsedMs<=1500)).toBe(true);
  await frame.locator('#surface').tap();
  await frame.getByRole('button',{name:'Налаштування гри',exact:true}).tap();
  const quality=page.getByRole('checkbox',{name:'Якісний голос (більше пам’яті)'});
  await expect(quality).not.toBeChecked();
  await quality.check();await expect(quality).toBeChecked();
  await page.locator('[data-call-video-settings]').getByRole('button',{name:'Закрити',exact:true}).click();
  // With no PC paired, high-quality mode still must not start browser Piper.
  await type(frame,'Мене звати Кіра.');
  await expect.poll(()=>frame.locator('body').evaluate(()=>window.mockSystemVoice.dispatches.length),{timeout:2500}).toBe(4);
  const opted=await frame.locator('body').evaluate(()=>window.mockSystemVoice);
  expect(opted.workers).toBe(0);
  expect(voiceLoads).toEqual([]);
  expect(opted.dispatches[3].elapsedMs).toBeLessThanOrEqual(1500);
  evidence.systemVoice??=[];
  evidence.systemVoice.push({device,mockOnly:true,stalledReactions:receipt.stallCount,dispatches:receipt.dispatches,qualityWithoutPc:opted.dispatches[3],workerStarts:opted.workers,modelRequests:voiceLoads.length});
 }finally{await context.close();}
}

async function loopback(){
 const endpoint=process.env.VIDEO_MODE_RTC_ENDPOINT??'http://127.0.0.1:8765';
 const token=process.env.NEURAL_TOKEN;
 if(!token||!endpoint.startsWith('http://127.0.0.1:')||live)throw Error('Use an isolated local stream fixture only');
 const context=await profile('iPhone 13',12), page=await context.newPage(), requests=[];
 const code=Buffer.from(JSON.stringify({v:1,url:endpoint,token})).toString('base64url');
 page.on('request',req=>{
  if(req.url().startsWith(endpoint+'/api/neural/'))requests.push({route:new URL(req.url()).pathname,path:req.postDataJSON()});
 });
 await context.addInitScript(()=>{
  if(location.pathname.endsWith('/video-mode/'))return;
  localStorage.setItem('tykho:age','true');
  localStorage.setItem('tykho:avatar',JSON.stringify({gender:'female'}));
  localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'mira-2',male:''}}));
 });
 const pairing=new URL('?video=1',url);
 pairing.hash='neural='+code;
 try{await page.goto(pairing.href);}catch{throw Error('Local game did not open');}
 const frame=installedFrame(page),call=frame.locator('#call');
 await expect(call).toHaveAttribute('data-screen','incoming');
 await expect.poll(()=>new URL(page.url()).hash==='').toBe(true);
 await frame.getByRole('button',{name:'Відповісти'}).tap();
 await expect(call).toHaveAttribute('data-pack-version','4');
 await expect(call).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect(frame.locator('#pc')).toBeHidden();
 await frame.locator('#surface').tap();
 await frame.locator('#pc').tap();
 await expect(frame.locator('#pairing')).toBeVisible();
 expect((await frame.getByLabel('Код із ПК').inputValue())===code).toBe(true);
 expect(requests.length).toBe(0);
 await frame.getByRole('button',{name:'Під’єднати',exact:true}).tap();
 await expect(frame.locator('#state')).toContainText('тестовий режим',{timeout:15000});
 await expect(call).toHaveAttribute('data-audio','idle',{timeout:16000});
 await type(frame,'Мене звати Олена.');
 await expect(frame.locator('video[data-peer-active=true]')).toHaveAttribute('data-ready','true',{timeout:16000});
 await expect(frame.locator('#caption')).toContainText('Олено');
 const stream=await frame.locator('video[data-peer-active=true]').evaluate(video=>({
   width:video.videoWidth,height:video.videoHeight,audio:video.srcObject.getAudioTracks().length,
   video:video.srcObject.getVideoTracks().length,decodedFrames:video.getVideoPlaybackQuality()?.totalVideoFrames,
 }));
 expect(stream.audio).toBe(1);expect(stream.video).toBe(1);expect(stream.width).toBeGreaterThan(0);
 const offer=requests.find(r=>r.route.endsWith('/offer'))?.path;
 const send=requests.find(r=>r.route.endsWith('/speak'))?.path;
 expect(offer.character).toBe('mira');
 expect(offer.sdp.match(/^a=recvonly\s*$/gm)?.length).toBe(2);
 expect(Object.keys(send).sort()).toEqual(['character','language','sessionId','text','utteranceId']);
 evidence.pc={kind:'localhost aiortc deterministic fixture',stream,menuExplicit:true,qrNotSent:true,recvonly:true};
 await shot(page,'chromium-loopback-stub');
 await context.close();
}
async function leonidStates(device,gender,face){
 const context=await profile(device,12), page=await context.newPage(), requests=[];
 await context.addInitScript(({gender,face})=>{
   if(location.pathname.endsWith('/video-mode/')){
     window.motionSeen=[];
     new MutationObserver(()=>{
       const call=document.querySelector('#call');
       if(call?.dataset.motionSource==='leonid-v4')window.motionSeen.push(call.dataset.clip);
     }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-clip','data-motion-source']});
     return;
   }
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
   localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'',male:'',[gender]:face}}));
 },{gender,face});
 await page.goto(new URL('?video=0',url).href);
 await await3D(page);
 // Simulate an existing 3D/PWA user with a stale, pre-upgrade cache.
 const oldCache=await page.evaluate(async({face,base})=>{
  const scope=new URL('video-mode/',base);
  const old=await caches.open('tykho-preview:neural-media-graded-r2:'+scope.pathname);
  const stale=new URL('media-r2/neural-packs/v4/'+face+'/manifest.json',scope);
  await old.put(stale,new Response('stale pre-upgrade entry'));
  return (await old.match(stale)).ok;
 },{face,base:url});
 expect(oldCache).toBe(true);
 page.on('request',req=>{if(req.url().includes('/video-mode/media-'))requests.push(req.url());});
 await page.goto(new URL('?video=1',url).href);
 const f=installedFrame(page), c=f.locator('#call');
 await expect(c).toHaveAttribute('data-screen','incoming');await expect(c).toHaveAttribute('data-portrait',face);
 await f.getByRole('button',{name:'Відповісти'}).tap();
 await expect(c).toHaveAttribute('data-pack-version','4');
 await expect(c).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect.poll(()=>f.locator('body').evaluate(()=>window.motionSeen.includes('greet'))).toBe(true);
 await expect(c).toHaveAttribute('data-clip','listen',{timeout:18000});
 await expect(c).toHaveAttribute('data-motion-source','leonid-v4');
 const expectedTier=grade||compact?'media-mobile-'+expectedPixels(device)[0]+'-':'media-r5/';
 expect(requests.some(r=>r.includes('/'+expectedTier)&&r.includes('/neural-packs/v4/'+face))).toBe(true);
 expect(requests.some(r=>r.includes('/media-r2/'))).toBe(false);
 await shot(page,face+'-leonid-v4-listen');
 evidence.leonid??=[];
 evidence.leonid.push({device,face,silentGreetingBeforeSpeech:true,silentListening:true,warmCacheRevisionBypassed:true});
 await context.close();
}

try{
 if(rtcTest&&SINGLE_MIRA_PORTRAIT)throw Error('Paired PC stream is unavailable in the single portrait release');
 if(process.env.SYSTEM_VOICE_ONLY==='1'){
   await reviewSystemVoice('iPhone 13');await reviewSystemVoice('iPhone SE');
  if(compact)await reviewSystemVoice('iPhone SE',{stallReaction:true});
   await writeFile(path.join(out,'system-voice.json'),JSON.stringify(evidence,null,2)+'\n');
   console.log(JSON.stringify(evidence));
 }else if(process.env.HANDHELD_RECORD_ONLY==='1'){
   console.log(JSON.stringify(await recordVideoHandheld(browser,url)));
 }else if(process.env.HANDHELD_ONLY==='1'){
   await reviewVideoHandheld(browser,url,{record:process.env.HANDHELD_RECORD==='1'});
 }else if(rtcTest){
  await loopback();
  await writeFile(path.join(out,'pc-browser.json'),JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
 }else{
 const context=await profile('iPhone 13',12), page=await context.newPage(), requests=[];
 page.on('request',req=>{if(new URL(req.url()).pathname.includes('/video-mode/'))requests.push(req.url());});
 await page.goto(url);
 // The normal entry must select the only enabled portrait without visiting a 3D screen or settings.
 await page.locator('#entry-yes').tap();
 await expect(page.locator('[data-persona="male"]')).toHaveCount(0);
 await expect(page.locator('[data-persona="female"]')).toHaveCount(1);
 await page.locator('[data-persona="female"]').tap();
 await expect(page.locator(sel.frame)).toBeVisible({timeout:20000});
 let frame=installedFrame(page),call=frame.locator('#call');
 await expect(call).toHaveAttribute('data-portrait',SINGLE_MIRA_PORTRAIT);
 await expect(call).toHaveAttribute('data-screen','incoming');
 await shot(page,'iphone13-incoming');
 // Give incoming warmup a chance; no rich background clips can load here.
 await page.waitForTimeout(600);
 expect(requests.some(uri=>uri.includes('/say-rich-'))).toBe(false);
 // An identical message from the outer window cannot invoke the iframe-only fallback.
 await page.evaluate(()=>window.postMessage({type:'tykho:video-fallback'},location.origin));
 await expect(page.locator(sel.frame)).toBeVisible();
 await frame.getByRole('button',{name:'Відповісти'}).tap();
 await expect(call).toHaveAttribute('data-pack','hd',{timeout:18000});
 await expect(call).toHaveAttribute('data-pack-version','4');
 await expect(frame.locator('#pc')).toBeHidden();
 await expect(call).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect(frame.locator('#caption')).toContainText('Привіт');
 const px=await frame.locator('.film[data-front=true]').first().evaluate(v=>v instanceof HTMLCanvasElement?[v.width,v.height]:[v.videoWidth,v.videoHeight]);
 expect(px).toEqual(expectedPixels('iPhone 13'));
 expect(new URL(page.url()).pathname).toBe(prefix);
 await shot(page,'iphone13-video-day');
 await expect(call).toHaveAttribute('data-clip','listen',{timeout:20000});
 await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
 await frame.locator('#surface').tap();
 await expect(frame.locator('#pc')).toBeHidden();
 await expect(frame.locator('#game-rockets')).toBeHidden();
 // Inject a final SpeechRecognition API event (not physical audio).
 await expect(call).toHaveAttribute('data-mic','listening');
 await frame.locator('body').evaluate(()=>{
   const r=window.testRecognizer;
   const result=Object.assign([{transcript:'Я втомилася.'}],{isFinal:true});
   r.onresult({resultIndex:0,results:[result]});
 });
 await expect(call).toHaveAttribute('data-reply','cached',{timeout:20000});
 await expect(call).toHaveAttribute('data-clip','rich-mira-tired-01');
 await expect(call).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect(frame.locator('#caption')).not.toBeEmpty();
 await expect(frame.locator('.film[data-front=true]').first()).toBeVisible();
 await shot(page,'iphone13-v4-cached-line');
 await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
 await type(frame,'Скинь фото');
 const selfie=frame.locator('[data-call-photo-peek=selfie]');
 await expect(selfie).toBeVisible({timeout:7000});
 await selfie.getByRole('button').first().tap();
 await expect(frame.locator('[data-photo-full="selfie"]').last()).toBeVisible();
 await shot(page,'iphone13-selfie');
 await frame.getByRole('button',{name:'Закрити фото',exact:true}).tap();
 await expect(frame.locator('#caption')).toContainText('Ось',{timeout:35000});
 await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
 await type(frame,'Мене звати Павло.');
 await expect(frame.locator('#caption')).toContainText('Павле',{timeout:35000});
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('tykho:local-dialog-name'))).toBe('Павло');
 await page.goto(new URL('?video=0',url).href);
 await await3D(page);
 await page.goto(new URL('?video=1',url).href);
 await expect(installedFrame(page).locator('#call')).toHaveAttribute('data-portrait',SINGLE_MIRA_PORTRAIT,{timeout:20000});
 evidence.profiles.push({device:'iPhone 13',defaultVideo:true,microphoneFixture:true,face:SINGLE_MIRA_PORTRAIT,pixels:px,photo:true,sharedGameMemory:true,queryOverrides:true,parentStillGame:true,forgedParentMessageIgnored:true,packVersion:4,unverifiedPcPairingDisabled:true,newCachedReply:true,noBackgroundClipsWhileRinging:true});
 await context.close();

 const small=await profile('iPhone SE',23), se=await small.newPage();
 const seSex='female', seFace=SINGLE_MIRA_PORTRAIT;
 await se.goto(new URL('?video=1',url).href);
 await se.locator('#entry-yes').tap();
 await se.locator('[data-persona="'+seSex+'"]').tap();
 await expect(se.locator(sel.frame)).toBeVisible({timeout:20000});
 const sf=installedFrame(se), sc=sf.locator('#call');
 await expect(sc).toHaveAttribute('data-portrait',seFace);
 await sf.getByRole('button',{name:'Відповісти'}).tap();
 await expect(sc).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect(sf.locator('#caption')).toContainText('Не спиться?');
 await expect(sc).toHaveAttribute('data-pack-version','4');
 const nightSize=await sf.locator('.film[data-front=true]').first().evaluate(v=>v instanceof HTMLCanvasElement?[v.width,v.height]:[v.videoWidth,v.videoHeight]);
 expect(nightSize).toEqual(expectedPixels('iPhone SE'));
 await shot(se,'iphonese-video-night');
 await expect(sc).toHaveAttribute('data-audio','idle',{timeout:20000});
 const micBefore=await sf.locator('body').evaluate(()=>window.micFixture);
 await sf.locator('#surface').tap();
 await sf.getByRole('button',{name:'Налаштування гри',exact:true}).tap();
 await expect(se.locator('[data-call-video-settings]')).toBeVisible();
 await expect(se.locator(sel.face(seSex))).toHaveCount(0);
 await expect(se.locator(sel.three)).toHaveCount(0);
 await expect(se.locator(sel.video)).toHaveCount(0);
 await expect(se.locator('[data-call-video-companion]')).toHaveCount(MARKO_ENABLED?1:0);
 await expect.poll(()=>sf.locator('body').evaluate(()=>window.micFixture.stops)).toBeGreaterThan(micBefore.stops);
 await se.locator('[data-call-video-settings]').getByRole('button',{name:'Закрити',exact:true}).tap();
 await expect.poll(()=>sf.locator('body').evaluate(()=>window.micFixture.starts)).toBe(micBefore.starts+1);
 await expect(sc).toHaveAttribute('data-portrait',seFace);
 await se.goto(new URL('?video=0',url).href);
 await await3D(se);
 evidence.profiles.push({device:'iPhone SE',automaticMira2:true,face:seFace,nightCaption:true,pixels:nightSize,micPausesInSettings:true,returnTo3D:true});
 if(!live){
   // A selected portrait is not a permanent trap if all pack revisions fail.
   blockPacks=true;
   const offline=await profile('iPhone SE',23), bad=await offline.newPage();
   await bad.addInitScript(()=>{
     if(location.pathname.endsWith('/video-mode/'))return;
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender:'male'}));
     localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'',male:'marko-3'}}));
   });
   await bad.goto(new URL('?video=1',url).href);
   await expect(bad.locator(sel.frame)).toHaveAttribute('src',
      new RegExp('face='+SINGLE_MIRA_PORTRAIT+'(?:&|$)','u'),{timeout:20000});
   await await3D(bad);
   evidence.packFailureFallback=true;
   await shot(bad,'iphonese-automatic-3d-fallback');
   await offline.close();
   blockPacks=false;
 }
 await small.close();
 // Archived portrait state checks remain in the standalone function; verify that no archived face is fetched in this release.
 expect(requests.filter(uri=>isDisabledCompanionAsset(new URL(uri).pathname))).toEqual([]);
 for(const id of knownPortraitIds.filter(isDisabledCompanionAsset)){
   const response=await fetch(new URL('video-mode/portraits/'+id+'.webp',url));
   expect(response.status).toBe(404);
 }
 if(!live&&process.env.VIDEO_MODE_BROWSER!=='chromium'){
  await reviewSystemVoice('iPhone 13');await reviewSystemVoice('iPhone SE');
  if(compact)await reviewSystemVoice('iPhone SE',{stallReaction:true});
 }
 await writeFile(path.join(out,'browser.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
 await reviewVideoHandheld(browser,url,{record:process.env.HANDHELD_RECORD==='1'});
 }
}finally{await browser.close();server.close();}
