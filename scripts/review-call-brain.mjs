import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';

const url=process.env.CALL_BRAIN_URL||'http://127.0.0.1:4219/ai-companion-game/';
const server=process.env.CALL_BRAIN_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4219',REVIEW_DIST:'dist'},stdio:'inherit',
});
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>75||server.exitCode!==null)throw Error('Local call review unavailable');
   await delay(120);
 }
 const serviceWorker=await fetch(new URL('sw.js',url)).then(response=>response.text());
 const release=JSON.parse(serviceWorker.match(/^const release = (.+);$/mu)?.[1]??'null');
 if(!(release?.brainModel||release?.brainModels))throw Error('Missing versioned model cache configuration');
 expect(release.buildAssets.filter(path=>/brain-runtime|call-brain-local\.worker|wllama|ort-wasm-simd-threaded/u.test(path))).toEqual([]);
 browser=await webkit.launch();
 const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC'});
 const modelRequests=[],errors=[];
 page.on('request',req=>{if(!new URL(req.url()).pathname.includes('/voice/')&&/huggingface\.co|brain-runtime|call-brain-local\.worker|wllama|ort-wasm-simd-threaded|\.onnx(?:_data)?(?:$|[?])|\.gguf(?:$|[?])/.test(req.url()))modelRequests.push(req.url())});
 page.on('pageerror',err=>errors.push(String(err)));
 await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
 await page.goto(new URL("?video=0",url).href,{waitUntil:'domcontentloaded'});
 const button=name=>page.getByRole('button',{name,exact:true});
 const active=page.locator('main[data-call-screen=active]');
 const caption=page.locator('.video-call-caption');
 const submit=async(message,pattern)=>{
   if(!await button('Написати повідомлення').isVisible())await button('Керування дзвінком').tap();
   await button('Написати повідомлення').tap();
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(message);
   await button('Надіслати повідомлення').tap();
   await expect(caption).toContainText(pattern);
 };
 const hangup=async()=>{
   if(!await button('Завершити дзвінок').isVisible())await button('Керування дзвінком').tap();
   await button('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
 };
 const settings=async()=>{
   await button('Налаштування').tap();
   const dialog=page.getByRole('dialog',{name:'Налаштування'});
   await expect(dialog).toBeVisible();
   return dialog;
 };
 await button('Мені є 18').tap();await button('Міра').tap();
 await expect(active).toHaveAttribute('data-call-connection','unset');
 await expect(active.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:35000});
 await submit('Мого кота звати Луна.',/./u);
 await submit('Нагадай, як звати мою кішку?',/Луна/u);
 expect(await page.evaluate(()=>localStorage.getItem('tykho:local-brain-facts-v1'))).toBeNull();
 await hangup();
 const optIn=await settings();
 await optIn.getByLabel('Запам’ятовувати більше деталей між дзвінками').check();
 await optIn.getByRole('button',{name:'Перевірити й зберегти',exact:true}).tap();
 await optIn.getByRole('button',{name:'Закрити',exact:true}).tap();
 await button('Подзвонити знову').tap();
 await submit('Мій велосипед зелений.',/зелений/u);
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('tykho:local-brain-facts-v1'))[0].text)).toBe('зелений');
 await hangup();await button('Подзвонити знову').tap();
 await submit('Якого кольору мій велосипед?',/зелений/u);
 await hangup();
 const clear=await settings();
 await clear.getByRole('button',{name:'Стерти пам’ять браузера',exact:true}).tap();
 expect(await page.evaluate(()=>localStorage.getItem('tykho:local-brain-facts-v1'))).toBeNull();
 expect(modelRequests).toEqual([]);
 expect(errors).toEqual([]);
 console.log(JSON.stringify({profile:'Playwright WebKit iPhone 13',url,defaultModelRequests:modelRequests.length,
   fallback:'typed dialogue, same-call recall, opt-in recall after hang-up, delete verified',errors}));
}finally{await browser?.close();server?.kill()}
