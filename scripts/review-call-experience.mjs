import {chromium,webkit,devices,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import sharp from 'sharp';
const engine=process.env.CALL_ENGINE==='chromium'?chromium:webkit;
const browser=await engine.launch(engine===chromium?{executablePath:'/usr/bin/chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']}:{});
const url=process.env.CALL_URL??'http://127.0.0.1:4173/';
for(const out of ['subtitles','call-end'])await mkdir('status/review/'+out,{recursive:true});
try{
 for(const [gender,profile] of [['female','iPhone 13'],['male','iPhone SE']]){
   const page=await browser.newPage({...devices[profile],viewport:{width:390,height:844},screen:{width:390,height:844},locale:'en-GB',timezoneId:'UTC',serviceWorkers:'block'});
   const errors=[];page.on('pageerror',err=>errors.push(String(err)));
   await page.addInitScript(()=>{
     Date.prototype.getHours=()=>14;
     window.reviewSpoken=[];
     window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
     let sequence=0;
     Object.defineProperty(window,'speechSynthesis',{value:{
       getVoices:()=>[],resume(){}, cancel(){sequence++;},
       speak(utterance){
         window.reviewSpoken.push({text:utterance.text,volume:utterance.volume});
         const id=++sequence, offsets=Array.from(utterance.text.matchAll(/\S+/gu),word=>word.index);
         setTimeout(()=>{if(id===sequence)utterance.onstart?.()},30);
         offsets.forEach((offset,index)=>setTimeout(()=>{if(id===sequence)utterance.onboundary?.({name:'word',charIndex:offset})},50+index*190));
         setTimeout(()=>{if(id===sequence)utterance.onend?.()},80+offsets.length*190);
       }
     }});
   });
   const b=name=>page.getByRole('button',{name,exact:true});
   const surface=b('Керування дзвінком'), caption=page.locator('[data-caption-words]');
   await page.goto(url);
   await expect(page.locator('html')).toHaveAttribute('lang','uk');
   await b('Мені є 18').tap();
   await page.locator('[data-persona='+gender+']').tap();
   await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:60_000});
   await surface.tap();
   await expect(page.getByRole('checkbox',{name:'Субтитри'})).toBeChecked();
   await page.getByRole('slider',{name:'Гучність голосу'}).fill('60');
   await page.getByRole('checkbox',{name:'Субтитри'}).uncheck();
   await b('Без звуку').tap();
   await expect(page.getByRole('checkbox',{name:'Субтитри'})).toBeChecked();
   await expect(page.getByRole('checkbox',{name:'Субтитри'})).toBeDisabled();
   await b('Без звуку').tap();
   await expect(page.getByRole('checkbox',{name:'Субтитри'})).not.toBeChecked();
   await page.getByRole('checkbox',{name:'Субтитри'}).check();
   await b('Написати повідомлення').tap();
   const phrase='У мене завтра співбесіда.';
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(phrase);
   await b('Надіслати повідомлення').tap();
   await expect(page.locator('[data-human-caption]')).toHaveText(phrase);
   await expect.poll(()=>page.evaluate(()=>window.reviewSpoken.at(-1)?.volume)).toBe(.6);
   await expect(caption).not.toBeEmpty();
   await page.waitForTimeout(800);
   if(!process.env.CALL_NO_SHOTS)await sharp(await page.screenshot({scale:'css'})).webp({quality:83}).toFile('status/review/subtitles/'+gender+'.webp');
   await expect(page.locator('[data-human-caption]')).toHaveCount(0,{timeout:4200});
   if(!await b('Завершити дзвінок').isVisible())await surface.tap();
   await b('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
   await expect(page.locator('.call-duration time')).toHaveText(/^\d{2}:\d{2}$/);
   await expect(page.locator('.call-farewell')).toHaveText('Удачі завтра на співбесіді!');
   await expect.poll(()=>page.evaluate(()=>window.reviewSpoken.at(-1))).toEqual({text:'Удачі завтра на співбесіді!',volume:.6});
   if(!process.env.CALL_NO_SHOTS)await sharp(await page.screenshot({scale:'css'})).webp({quality:83}).toFile('status/review/call-end/'+gender+'.webp');
   await page.reload();
   await expect(surface).toBeVisible();
   await surface.tap();
   await expect(page.getByRole('slider',{name:'Гучність голосу'})).toHaveValue('60');
   await page.goto(new URL('?lang=en&avatar=rb',url).href);
   await expect(page.locator('html')).toHaveAttribute('lang','en');
   // The explicit Rocketbox alias is equivalent to the default model.
   await expect(page.locator('[data-avatar-variant="rb"][data-avatar-ready=true] canvas')).toBeVisible({timeout:60_000});
   await page.getByRole('button',{name:'Call controls',exact:true}).tap();
   await expect(page.getByRole('button',{name:'Room',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:/^(Outfit|Hair|Clothes)$/i})).toHaveCount(0);
   expect(errors).toEqual([]);
   await page.close();
   console.log(profile,gender,'passed voice boundary stub, volume, mute, farewell, persistence, language and Rocketbox route');
 }
}finally{await browser.close()}
