import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {devices,webkit,expect} from '@playwright/test';
const prefix='/ai-companion-game/';
const root=path.resolve(process.env.NEURAL_PREVIEW_DIST??'dist');
const out=path.resolve(process.env.NEURAL_PREVIEW_REVIEW??'status/review/neural-preview-v3');
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
let cut=false;
const server=http.createServer(async(req,res)=>{
  if(cut){res.destroy();return;}
  const url=new URL(req.url,'http://127.0.0.1');
  if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return}
  const name=url.pathname.slice(prefix.length)+(url.pathname.endsWith('/')?'index.html':'');
  try{const data=await readFile(path.join(root,name));res.writeHead(200,{'content-type':types[path.extname(name)]??'application/octet-stream'}).end(data);}
  catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+prefix+'preview/neural/';
const browser=await webkit.launch(process.env.NEURAL_WEBKIT_EXECUTABLE?{executablePath:process.env.NEURAL_WEBKIT_EXECUTABLE}:{});
const evidence={webKit:browser.version(),physicalDevice:false,voice:'real Piper ONNX WASM; typed stimuli to avoid requiring a Web Speech service',checks:[]};
try{
 const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA'});
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{Date.prototype.getHours=()=>12;});
 const call=page.locator('#call'), cap=page.locator('#caption');
 const b=name=>page.getByRole('button',{name,exact:true});
 async function enter(){
   await page.locator('[data-face="mira-1"]').click();
   await b('Відповісти').click();
   await expect(call).toHaveAttribute('data-screen','active');
 }
 async function waitIdle(){await expect(call).toHaveAttribute('data-clip','listen',{timeout:35000});await expect(call).toHaveAttribute('data-audio','idle',{timeout:35000});}
 async function ask(text){
   await page.locator('#surface').click();
   await b('Написати').click();
   await page.getByRole('textbox',{name:'Твоя репліка'}).fill(text);
   await b('Надіслати').click();
 }
 async function result(kind,expected){
   await expect(call).toHaveAttribute('data-reply',kind,{timeout:35000});
   await expect(cap).toContainText(expected,{timeout:35000});
   await expect(call).toHaveAttribute('data-audio','playing',{timeout:35000});
   return cap.innerText();
 }
 await page.goto(url);await enter();
 evidence.checks.push({exact:await result('cached','Як до тебе звертатися?')});
 await expect(call).toHaveAttribute('data-voice-cache','ready',{timeout:35000});
 await waitIdle();await ask('Привіт!');
 evidence.checks.push({near:await result('cached','Як ти?')});
 await waitIdle();await page.locator('#surface').click();await b('Пам’ять').click();
 await page.locator('#remember').check();await b('Готово').click();
 await ask('Мого кота звати Барсик.');
 evidence.checks.push({newFact:await result('piper','Барсик')});await waitIdle();
 await ask('Скинь фото');
 const peek=page.locator('[data-call-photo-peek=selfie]');
 await expect(peek).toBeVisible({timeout:8000});
 await peek.getByRole('button').first().click();
 await expect(page.locator('[data-photo-full=selfie]')).toBeVisible();
 await page.screenshot({path:path.join(out,'selfie-iphone13.png')});
 await b('Закрити фото').click();
 await expect(page.locator('[data-photo-full=selfie]')).toBeHidden();
 evidence.checks.push({photo:'neural selfie'});
 await waitIdle();
 await expect(call).toHaveAttribute('data-cache','ready',{timeout:35000});
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/preview/neural/offline.js'));
 cut=true;
 await page.reload({waitUntil:'domcontentloaded'});
 await enter();await waitIdle();
 await ask('Як звати мого кота?');
 const recall=await result('piper','Барсик');
 const timing=await call.evaluate(el=>Number(el.dataset.voiceStarted)-Number(el.dataset.thinkStarted));
 expect(timing).toBeGreaterThanOrEqual(490);
 await page.waitForFunction(()=>!document.querySelector('#mouth-motion').hidden);
 const motion=await page.locator('.film[data-front=true]').first().evaluate(async v=>{const before=v.currentTime;await new Promise(r=>setTimeout(r,150));return {moving:v.currentTime>before,loop:v.loop};});
 expect(motion).toEqual({moving:true,loop:true});
 evidence.checks.push({offlineReload:true,recall,thinkToVoiceMs:Math.round(timing),motion});
 await page.screenshot({path:path.join(out,'piper-memory-offline-iphone13.png')});
 await waitIdle();await ask('Покажи фото чашки');
 const cup=page.locator('[data-call-photo-peek=cup]');
 await expect(cup).toBeVisible({timeout:8000});
 await cup.getByRole('button').first().click();
 await expect(page.locator('[data-photo-full=cup]')).toBeVisible();
 await expect(page.getByRole('link',{name:'Джерело'})).toHaveAttribute('href',/commons.wikimedia.org/);
 await b('Закрити фото').click();
 evidence.checks.push({photo:'credited local cup while offline'});
 await waitIdle();
 await page.locator('#surface').click();await b('Пам’ять').click();await b('Очистити пам’ять').click();await b('Готово').click();
 await ask('Як звати мого кота?');
 const erased=await result('piper','');
 expect(erased).not.toContain('Барсик');
 evidence.checks.push({cleared:true});expect(errors).toEqual([]);
 await writeFile(path.join(out,'dialogue-photos.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();server.close();}
