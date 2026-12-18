import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {devices,webkit,expect} from '@playwright/test';
import sharp from 'sharp';

const prefix='/ai-companion-game/';
const root=path.resolve(process.env.VIDEO_MODE_DIST??'dist');
const out=path.resolve(process.env.VIDEO_MODE_REVIEW??'status/review/video-mode');
const live=!!process.env.VIDEO_MODE_URL;
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.glb':'model/gltf-binary','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream','.webmanifest':'application/manifest+json'};
let blockPacks=false;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return}
 if(blockPacks&&url.pathname.startsWith(prefix+'video-mode/media-r2/')&&url.pathname.endsWith('/manifest.json')){setTimeout(()=>res.writeHead(503).end(),350);return;}
 const name=url.pathname.slice(prefix.length)+(url.pathname.endsWith('/')?'index.html':'');
 try{const data=await readFile(path.join(root,name));res.writeHead(200,{'content-type':types[path.extname(name)]??'application/octet-stream'}).end(data);}
 catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=process.env.VIDEO_MODE_URL??'http://127.0.0.1:'+server.address().port+prefix;
const browser=await webkit.launch(process.env.VIDEO_MODE_WEBKIT_EXECUTABLE?{executablePath:process.env.VIDEO_MODE_WEBKIT_EXECUTABLE}:{});
const evidence={engine:browser.version(),physicalDevice:false,recognition:'browser API fixture, no real microphone',testedEntry:live?url:prefix,profiles:[]};
const sel={frame:'iframe[data-call-video-frame]',video:'button[data-call-video-option="video"]',three:'button[data-call-video-option="3d"]',face:id=>'select[data-call-video-face="'+id+'"]'};
async function shot(page,id){await sharp(await page.screenshot()).resize({width:585}).webp({quality:79}).toFile(path.join(out,id+'.webp'));}
function installedFrame(page){return page.frameLocator(sel.frame);}
async function settings(page){
 const gear=page.getByRole('button',{name:'Налаштування',exact:true});
 if(!await gear.isVisible())await page.getByRole('button',{name:'Керування дзвінком',exact:true}).tap();
 await gear.tap();
 await expect(page.locator(sel.video)).toBeVisible({timeout:10000});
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
     start(){window.micFixture.starts++;queueMicrotask(()=>this.onstart?.());}
     abort(){window.micFixture.stops++;}
   };
   Object.defineProperty(window,'SpeechRecognition',{value:fake});
   Object.defineProperty(window,'webkitSpeechRecognition',{value:fake});
 },hour);
 return context;
}

try{
 const context=await profile('iPhone 13',12), page=await context.newPage(), requests=[];
 page.on('request',req=>{if(new URL(req.url()).pathname.includes('/video-mode/'))requests.push(req.url());});
 await page.goto(url);
 // A fresh user sees the regular game and incurs no opt-in data cost.
 await page.locator('#entry-yes').tap();
 await page.locator('[data-persona="female"]').tap();
 await await3D(page);await expect(page.locator('.video-call canvas').first()).toBeVisible({timeout:30000});
 expect(requests).toEqual([]);
 await shot(page,'iphone13-default-3d');
 await settings(page);
 await expect(page.locator(sel.face('female')).locator('option')).toHaveCount(4);
 await expect(page.locator(sel.face('male')).locator('option')).toHaveCount(4);
 await shot(page,'iphone13-settings');
 await page.locator(sel.face('female')).selectOption('mira-2');
 await expect(page.locator(sel.frame)).toHaveCount(0);
 await page.locator(sel.video).tap();
 await expect(page.locator(sel.frame)).toBeVisible({timeout:20000});
 let frame=installedFrame(page),call=frame.locator('#call');
 await expect(call).toHaveAttribute('data-portrait','mira-2');
 await expect(call).toHaveAttribute('data-screen','incoming');
 await shot(page,'iphone13-incoming');
 // An identical message from the outer window cannot invoke the iframe-only fallback.
 await page.evaluate(()=>window.postMessage({type:'tykho:video-fallback'},location.origin));
 await expect(page.locator(sel.frame)).toBeVisible();
 await frame.getByRole('button',{name:'Відповісти'}).tap();
 await expect(call).toHaveAttribute('data-pack','hd',{timeout:18000});
 await expect(call).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect(frame.locator('#caption')).toContainText('Привіт');
 const px=await frame.locator('.film[data-front=true]').first().evaluate(v=>[v.videoWidth,v.videoHeight]);
 expect(px).toEqual([720,1280]);
 expect(new URL(page.url()).pathname).toBe(prefix);
 await shot(page,'iphone13-video-day');
 await expect(call).toHaveAttribute('data-clip','listen',{timeout:20000});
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
 await expect(installedFrame(page).locator('#call')).toHaveAttribute('data-portrait','mira-2',{timeout:20000});
 evidence.profiles.push({device:'iPhone 13',zeroOptionalRequestsAtDefault:true,explicitSettings:true,face:'mira-2',pixels:px,photo:true,sharedGameMemory:true,queryOverrides:true,parentStillGame:true,forgedParentMessageIgnored:true});
 await context.close();

 const small=await profile('iPhone SE',23), se=await small.newPage();
 await se.goto(new URL('?video=1',url).href);
 await se.locator('#entry-yes').tap();
 await se.locator('[data-persona="male"]').tap();
 await await3D(se);
 await configure(se,'male','marko-3');
 const sf=installedFrame(se), sc=sf.locator('#call');
 await expect(sc).toHaveAttribute('data-portrait','marko-3');
 await sf.getByRole('button',{name:'Відповісти'}).tap();
 await expect(sc).toHaveAttribute('data-audio','playing',{timeout:20000});
 await expect(sf.locator('#caption')).toContainText('Не спиться?');
 const nightSize=await sf.locator('.film[data-front=true]').first().evaluate(v=>[v.videoWidth,v.videoHeight]);
 expect(nightSize).toEqual([720,1280]);
 await shot(se,'iphonese-video-night');
 await expect(sc).toHaveAttribute('data-audio','idle',{timeout:20000});
 const micBefore=await sf.locator('body').evaluate(()=>window.micFixture);
 await sf.locator('#surface').tap();
 await sf.getByRole('button',{name:'Налаштування гри',exact:true}).tap();
 await expect(se.locator('[data-call-video-settings]')).toBeVisible();
 await expect(se.locator(sel.face('male'))).toHaveValue('marko-3');
 await expect.poll(()=>sf.locator('body').evaluate(()=>window.micFixture.stops)).toBeGreaterThan(micBefore.stops);
 await se.locator('[data-call-video-settings]').getByRole('button',{name:'Закрити',exact:true}).tap();
 await expect.poll(()=>sf.locator('body').evaluate(()=>window.micFixture.starts)).toBe(micBefore.starts+1);
 await expect(sc).toHaveAttribute('data-portrait','marko-3');
 await sf.locator('#surface').tap();
 await sf.getByRole('button',{name:'Налаштування гри',exact:true}).tap();
 await se.locator(sel.three).tap();
 await await3D(se);
 evidence.profiles.push({device:'iPhone SE',started3DEvenWithFlagAndNoFace:true,face:'marko-3',nightCaption:true,pixels:nightSize,micPausesInSettings:true,returnTo3D:true});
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
   await expect(bad.locator(sel.frame)).toBeVisible({timeout:20000});
   await await3D(bad);
   evidence.packFailureFallback=true;
   await shot(bad,'iphonese-automatic-3d-fallback');
   await offline.close();
   blockPacks=false;
 }
 await small.close();
 await writeFile(path.join(out,'browser.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();server.close();}
