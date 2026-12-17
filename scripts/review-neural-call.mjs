import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';

const out=resolve(process.env.NEURAL_REVIEW_OUT??'status/review/neural-call');
const root=process.env.REVIEW_URL??'http://127.0.0.1:4173/ai-companion-game/';
const url=new URL('?video=neural',root).href;
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'});
const evidence=[];
let browser;
await mkdir(out,{recursive:true});
try{
 if(server)for(let i=0;;i++){
   if(await fetch(root).then(r=>r.ok,()=>false))break;
   if(i===90||server.exitCode!==null)throw Error('Production preview failed to start');
   await delay(120);
 }
 browser=await webkit.launch();
 for(const [gender,name,hour] of [['female','Міра',12],['male','Марко',23]]){
   const context=await browser.newContext({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',viewport:{width:390,height:844},screen:{width:390,height:844},
     ...(process.env.NEURAL_REVIEW_VIDEO?{recordVideo:{dir:out,size:{width:390,height:844}}}:{})});
   const page=await context.newPage(), errors=[];
   page.on('pageerror',error=>errors.push(String(error)));
   await page.addInitScript(hour=>{
     Date.prototype.getHours=()=>hour;
     // Optional capture timeline stays test-side; no app debug switches.
     window.neuralPhases=[];
     const track=()=>{
       const value=document.querySelector('main')?.getAttribute('data-neural-call-phase');
       if(value&&value!==window.neuralPhases.at(-1)?.value)window.neuralPhases.push({value,at:performance.now()});
     };
     new MutationObserver(track).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-neural-call-phase']});
   },hour);
   const main=page.locator('main[data-call-screen]');
   const button=name=>page.getByRole('button',{name,exact:true});
   const surface=button('Керування дзвінком');
   const phase=expected=>expect(main).toHaveAttribute('data-neural-call-phase',expected,{timeout:12_000});
   const shot=key=>page.screenshot({path:join(out,gender+'-'+key+'.png'),scale:'css'});
   const controls=async name=>{
     for(let i=0;i<4;i++){
       if(!await button(name).isVisible())await surface.tap();
       try{await button(name).tap({force:true,timeout:1400});return}catch(error){if(i===3)throw error;}
     }
   };
   const say=async line=>{
     await controls('Написати повідомлення');
     await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(line);
     await button('Надіслати повідомлення').tap();
   };
   try{
     await page.goto(url,{waitUntil:'domcontentloaded'});
     await button('Мені є 18').tap();await button(name).tap();
     await phase('listen');
     await shot('listen');
     if(process.env.NEURAL_IDLE_ONLY){console.log('Real WebKit idle video decoded',gender);continue;}
     await expect(main).toHaveAttribute('data-call-light',hour===23?'night':'normal');
     await expect(button('Скинь фото')).toHaveCount(0);
     await surface.tap();await phase('speak');
     const clip=page.locator('[data-neural-speech][data-shown=true]');
     await expect(clip).toHaveAttribute('data-neural-speech',hour===23?'night':'day');
     const speed=await clip.evaluate(node=>node.playbackRate);
     expect(speed).toBe(hour===23?.9:1);
     await expect(page.locator('[data-caption-words]')).toBeVisible();
     const montage=await page.evaluate(()=>getComputedStyle(document.querySelector('.neural-call-layer')).transitionDuration);
     expect(montage).toBe('0.2s');
     await shot('speak');await phase('listen');
     await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:25_000});
     const before=await page.locator('.neural-call-layer').evaluate(node=>node.style.transform);
     await page.mouse.move(165,300);await page.mouse.down();await page.mouse.move(280,350,{steps:10});await page.mouse.up();
     await expect.poll(()=>page.locator('.neural-call-layer').evaluate(node=>node.style.transform),{timeout:4000}).not.toBe(before);
     await say('Не знаю, що мені робити.');
     await expect.poll(()=>page.evaluate(()=>window.neuralPhases.some(x=>x.value==='think'))).toBe(true);
     await expect.poll(()=>page.evaluate(()=>window.neuralPhases.filter(x=>x.value==='3d').length),{timeout:8000}).toBeGreaterThan(1);
     await phase('listen');
     await say('скинь фото');
     const card=page.locator('[data-call-photo-peek=selfie]');
     await expect(card).toBeVisible({timeout:9000});await phase('listen');await shot('photo');
     await card.tap();
     await expect(page.locator('[data-photo-full=selfie]')).toBeVisible();
     const v=await page.locator('[data-photo-full=selfie]').boundingBox();
     await page.mouse.move(v.x+v.width/2,v.y+v.height*.42);await page.mouse.down();
     await page.mouse.move(v.x+v.width/2,v.y+v.height*.75,{steps:8});await page.mouse.up();
     await expect(page.locator('[data-photo-full=selfie]')).toHaveCount(0);
     // Wait for this persona's pack to be stored, then use a new page in the
     // same context (no JS memory, no PC). A new navigation also tests the SW.
     await expect.poll(()=>page.evaluate(async()=>{
       const name=(await caches.keys()).find(n=>n.startsWith('tykho-neural:'));
       return name?(await (await caches.open(name)).keys()).length:0;
     }),{timeout:18000}).toBe(9);
     await page.evaluate(()=>navigator.serviceWorker.ready);
     await context.setOffline(true);
     await page.reload({waitUntil:'domcontentloaded'});
     await phase('listen');await surface.tap();await phase('speak');
     await shot('offline');await phase('listen');
     await controls('Завершити дзвінок');
     await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
     const phases=await page.evaluate(()=>window.neuralPhases);
     await expect(page.locator('[data-neural-speech=farewell][data-shown=true]')).toBeAttached({timeout:6000});
     expect(errors).toEqual([]);
     evidence.push({gender,hour,speed,transition:montage,offline:true,phases,photo:true,crop:true,errors});
   }catch(error){
     await shot('test-failure').catch(()=>{});
     console.error('Neural review state',gender,await main.getAttribute('data-neural-call-phase').catch(()=>null),
       await page.evaluate(()=>window.neuralPhases).catch(()=>null),errors);
     throw error;
   }finally{
     const video=page.video();
     await context.close();
     if(video)console.log(gender,'video:',await video.path());
   }
 }
 await writeFile(join(out,'browser.json'),JSON.stringify({browser:'Linux WPE WebKit / Playwright iPhone 13 profile',hardware:false,evidence},null,2)+'\n');
 console.log('Neural call review:',evidence.map(row=>row.gender).join(', '));
}finally{await browser?.close();server?.kill()}
